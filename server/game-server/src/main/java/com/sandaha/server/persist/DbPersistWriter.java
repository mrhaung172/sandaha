package com.sandaha.server.persist;

import com.sandaha.server.config.AppProperties;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicLong;
import java.util.zip.GZIPOutputStream;

/**
 * 单写线程批量异步落 PostgreSQL：t_game_event（事件） + t_room_state（gzip 快照） + 结算写战绩/积分。
 */
@Component
public class DbPersistWriter {
    private final PersistQueue queue;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final AppProperties props;
    private volatile boolean running = true;
    private Thread thread;

    private final AtomicLong eventsWritten = new AtomicLong();
    private final AtomicLong errors = new AtomicLong();
    private final AtomicLong batches = new AtomicLong();

    public DbPersistWriter(PersistQueue queue, JdbcTemplate jdbc,
                           PlatformTransactionManager txManager, AppProperties props) {
        this.queue = queue;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.props = props;
    }

    @PostConstruct
    public void start() {
        thread = new Thread(this::loop, "sd-persist-writer");
        thread.setDaemon(true);
        thread.start();
    }

    @PreDestroy
    public void stop() {
        running = false;
        if (thread != null) thread.interrupt();
    }

    public long eventsWritten() { return eventsWritten.get(); }
    public long errors() { return errors.get(); }
    public long batches() { return batches.get(); }

    private void loop() {
        int flushMs = props.getPersist().getFlushMs();
        int batchSize = props.getPersist().getBatchSize();
        while (running) {
            try {
                PersistOp first = queue.poll(flushMs);
                if (first == null) continue;
                List<PersistOp> batch = new ArrayList<>();
                batch.add(first);
                queue.drainTo(batch, batchSize - 1);
                processWithRetry(batch);
            } catch (InterruptedException e) {
                if (!running) break;
            } catch (Exception e) {
                errors.incrementAndGet();
                System.err.println("[persist] writer loop error: " + e.getMessage());
            }
        }
    }

    private void processWithRetry(List<PersistOp> batch) {
        Exception last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                tx.executeWithoutResult(status -> applyBatch(batch));
                batches.incrementAndGet();
                completeFutures(batch, null);
                return;
            } catch (Exception e) {
                last = e;
                errors.incrementAndGet();
                System.err.println("[persist] batch failed attempt " + (attempt + 1) + ": " + e.getMessage());
                try {
                    Thread.sleep(100L * (attempt + 1));
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        completeFutures(batch, last);
    }

    private void completeFutures(List<PersistOp> batch, Exception error) {
        for (PersistOp op : batch) {
            if (op.future != null) {
                if (error == null) op.future.complete(null);
                else op.future.completeExceptionally(error);
            }
        }
    }

    private void applyBatch(List<PersistOp> batch) {
        List<EventData> pendingEvents = new ArrayList<>();
        for (PersistOp op : batch) {
            pendingEvents.addAll(op.events);
            if (!op.snapshots.isEmpty() || !op.settles.isEmpty()) {
                flushEvents(pendingEvents);
                for (SnapshotData s : op.snapshots) upsertSnapshot(s);
                for (SettleData s : op.settles) applySettle(s);
            }
        }
        flushEvents(pendingEvents);
    }

    private void flushEvents(List<EventData> pending) {
        if (pending.isEmpty()) return;
        String sql = "INSERT INTO t_game_event (game_id, event_seq, room_id, event_type, payload, auto) " +
                "VALUES (?,?,?,?,?,?) ON CONFLICT (game_id, event_seq) DO NOTHING";
        List<Object[]> args = new ArrayList<>(pending.size());
        for (EventData e : pending) {
            args.add(new Object[]{
                    e.gameId, e.eventSeq, e.roomId, e.eventType,
                    (e.payloadJson == null ? "{}" : e.payloadJson).getBytes(StandardCharsets.UTF_8),
                    e.auto
            });
        }
        jdbc.batchUpdate(sql, args);
        eventsWritten.addAndGet(pending.size());
        pending.clear();
    }

    private void upsertSnapshot(SnapshotData s) {
        byte[] blob = gzip(s.stateJson == null ? "{}" : s.stateJson);
        String sql = "INSERT INTO t_room_state (room_id, room_code, game_id, round_no, status, event_seq, state_blob, updated_at) " +
                "VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP) " +
                "ON CONFLICT (room_id) DO UPDATE SET room_code=excluded.room_code, game_id=excluded.game_id, round_no=excluded.round_no, " +
                "status=excluded.status, event_seq=excluded.event_seq, state_blob=excluded.state_blob, updated_at=excluded.updated_at";
        jdbc.update(sql, s.roomId, s.roomCode, s.gameId, s.roundNo, s.status, s.eventSeq, blob);
        if ("ABORTED".equals(s.status)) {
            jdbc.update("UPDATE t_room SET status='ABORTED', finished_at=CURRENT_TIMESTAMP WHERE room_id=?", s.roomId);
        }
    }

    private void applySettle(SettleData s) {
        boolean finished = s.roundNo >= s.totalRounds;
        jdbc.update("INSERT INTO t_room (room_id, room_code, rule_profile_id, rule_profile_version, base_stake, owner_id, status, created_at, finished_at) " +
                        "VALUES (?,?,?, 1, ?, ?, ?, CURRENT_TIMESTAMP, CASE WHEN ? THEN CURRENT_TIMESTAMP END) " +
                        "ON CONFLICT (room_id) DO UPDATE SET status=excluded.status, finished_at=excluded.finished_at",
                s.roomId, s.roomCode, s.ruleProfileId, s.baseStake, s.ownerUserId, finished ? "FINISHED" : "PLAYING", finished);
        String recSql = "INSERT INTO t_game_record (game_id, room_id, round_no, seat, user_id, nickname, is_dealer, is_surrender, bid_score, trump, " +
                "xian_score, undercut_mult, bottom_points, grade, coin_delta, duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
                "ON CONFLICT (game_id, seat) DO NOTHING";
        String histSql = "INSERT INTO t_room_score_history (user_id, room_id, room_code, game_id, round_no, seat, delta, score_after, " +
                "base_stake, is_dealer, bid_score, xian_score, grade) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) " +
                "ON CONFLICT (game_id, user_id) DO NOTHING";
        for (RecordData r : s.records) {
            jdbc.update(recSql, s.gameId, s.roomId, s.roundNo, r.seat, r.userId, r.nickname == null ? "" : r.nickname,
                    r.isDealer, r.isSurrender,
                    r.bidScore, r.trump, r.xianScore, r.undercutMult, r.bottomPoints, r.grade, r.coinDelta, r.durationMs);
            if (r.userId > 0) {
                jdbc.update(histSql, r.userId, s.roomId, s.roomCode, s.gameId, s.roundNo, r.seat, r.coinDelta, r.scoreAfter,
                        s.baseStake, r.isDealer, r.bidScore, r.xianScore, r.grade);
            }
        }
        // 积分按房间维度累计（保存在房间快照与内存座位中），不再绑定/修改个人账号 t_user.coin
    }

    public static byte[] gzip(String s) {
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream(4096);
            try (GZIPOutputStream gz = new GZIPOutputStream(bos)) {
                gz.write(s.getBytes(StandardCharsets.UTF_8));
            }
            return bos.toByteArray();
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }
}
