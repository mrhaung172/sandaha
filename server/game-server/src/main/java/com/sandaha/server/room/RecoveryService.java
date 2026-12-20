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
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;

/** 启动时从 MySQL t_room_state 恢复进行中/刚结束的房间。 */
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
        try {
            userService.ensureSchema();
        } catch (Exception e) {
            System.err.println("[recovery] ensureSchema failed: " + e.getMessage());
        }
        try {
            userService.ensureDefaultRuleProfile();
        } catch (Exception e) {
            System.err.println("[recovery] ensureDefaultRuleProfile failed: " + e.getMessage());
        }
        try {
            recoverRooms();
        } catch (Exception e) {
            System.err.println("[recovery] failed: " + e.getMessage());
            e.printStackTrace();
        } finally {
            ready.set(true);
            System.out.println("[recovery] ready, recoveredRooms=" + recoveredRooms + ", costMs=" + (System.currentTimeMillis() - t0));
        }
    }

    private void recoverRooms() {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT room_id, room_code, game_id, round_no, status, event_seq, state_blob FROM t_room_state " +
                        "WHERE status IN ('PLAYING','FINISHED','SETTLING') ORDER BY updated_at ASC");
        for (Map<String, Object> row : rows) {
            try {
                byte[] blob = (byte[]) row.get("state_blob");
                String json = gunzip(blob);
                RoomSnapshot snap = mapper.readValue(json, RoomSnapshot.class);
                if (snap.roomId == null || snap.seats == null || snap.seats.isEmpty()) continue;
                RoomActor actor = new RoomActor(snap.roomId, snap.roomCode, snap.baseStake, snap.fillAi,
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

    public static String gunzip(byte[] data) throws Exception {
        try (GZIPInputStream gz = new GZIPInputStream(new ByteArrayInputStream(data));
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            gz.transferTo(bos);
            return bos.toString(StandardCharsets.UTF_8);
        }
    }
}
