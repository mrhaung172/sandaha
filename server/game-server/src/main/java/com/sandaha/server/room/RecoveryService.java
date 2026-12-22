package com.sandaha.server.room;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.service.UserService;
import com.sandaha.server.ws.SessionRegistry;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;

/** 启动时从 PostgreSQL t_room_state 恢复进行中/刚结束的房间。 */
@Component
public class RecoveryService implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final RoomManager roomManager;
    private final UserService userService;
    private final SessionRegistry sessions;
    private final PersistQueue persist;
    private final AppProperties props;
    private final TaskScheduler scheduler;
    private final AtomicBoolean ready = new AtomicBoolean(false);
    private int recoveredRooms = 0;

    public RecoveryService(JdbcTemplate jdbc, ObjectMapper mapper, RoomManager roomManager,
                           UserService userService, SessionRegistry sessions, PersistQueue persist,
                           AppProperties props, TaskScheduler scheduler) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.roomManager = roomManager;
        this.userService = userService;
        this.sessions = sessions;
        this.persist = persist;
        this.props = props;
        this.scheduler = scheduler;
    }

    public boolean isReady() { return ready.get(); }
    public int recoveredRooms() { return recoveredRooms; }

    @Override
    public void run(ApplicationArguments args) {
        long t0 = System.currentTimeMillis();
        userService.ensureDefaultRuleProfile();
        recoverRooms();
        ready.set(true);
        System.out.println("[recovery] ready, recoveredRooms=" + recoveredRooms + ", costMs=" + (System.currentTimeMillis() - t0));
    }

    private void recoverRooms() {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT room_id, room_code, game_id, round_no, status, event_seq, state_blob FROM t_room_state " +
                        "WHERE status IN ('PLAYING','FINISHED','SETTLING') ORDER BY updated_at ASC");
        for (Map<String, Object> row : rows) {
            try {
                byte[] blob = (byte[]) row.get("state_blob");
                RoomSnapshot snap = mapper.readValue(gunzip(blob), RoomSnapshot.class);
                if (snap.roomId == null || snap.seats == null || snap.seats.isEmpty()) continue;
                if ("PLAYING".equals(snap.status)) replayAfterSnapshot(snap);
                // 旧版房间没有约定局数，保留当时的最后一局，不自动加局。
                int totalRounds = snap.totalRounds > 0 ? snap.totalRounds : Math.max(1, snap.roundNo);
                RoomActor actor = new RoomActor(snap.roomId, snap.roomCode, snap.baseStake, totalRounds,
                        sessions, persist, mapper, props, scheduler, roomManager, roomManager.virtualExecutor());
                actor.restore(snap);
                roomManager.registerRecovered(actor);
                actor.onRecovered();
                recoveredRooms++;
            } catch (Exception e) {
                System.err.println("[recovery] skip room " + row.get("room_id") + ": " + e.getMessage());
            }
        }
    }

    /** 关键事件和快照同事务写入。只需补上快照之后已落库的普通动作，不再运行 AI 或重新广播。 */
    void replayAfterSnapshot(RoomSnapshot snap) throws IOException {
        var game = snap.game;
        var events = jdbc.queryForList(
                "SELECT event_seq, event_type, payload FROM t_game_event WHERE game_id=? AND event_seq>? ORDER BY event_seq",
                game.gameId, snap.eventSeq);
        for (var event : events) {
            int seq = ((Number) event.get("event_seq")).intValue();
            if (seq != snap.eventSeq + 1) throw new IOException("对局事件不连续，缺少 #" + (snap.eventSeq + 1));
            var data = mapper.readTree((byte[]) event.get("payload"));
            switch ((String) event.get("event_type")) {
                case "BID" -> game.bid(data.required("seat").intValue(), data.required("score").intValue());
                case "PLAY" -> game.play(data.required("seat").intValue(),
                        List.of(mapper.treeToValue(data.required("cardIds"), Integer[].class)));
                case "TRUSTEE" -> game.applyTrustee(data.required("seat").intValue(), data.required("auto").booleanValue());
                case "CALL_BIG" -> game.callBig(data.required("seat").intValue());
                case "PAOHUZI_ACTION" -> game.paohuzi.act(game, data.required("seat").intValue(),
                        data.required("step").intValue(), data.required("choice").intValue());
                case "TRICK_RESULT" -> { } // 第四手 PLAY 已完成判胜和计分
                default -> throw new IOException("未知快照后事件 " + event.get("event_type"));
            }
            snap.eventSeq = seq;
        }
    }

    public static String gunzip(byte[] data) throws Exception {
        try (GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(data));
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            gz.transferTo(bos);
            return bos.toString(StandardCharsets.UTF_8);
        }
    }
}
