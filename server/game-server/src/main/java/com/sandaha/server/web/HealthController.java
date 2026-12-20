package com.sandaha.server.web;

import com.sandaha.server.persist.DbPersistWriter;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.room.RecoveryService;
import com.sandaha.server.room.RoomManager;
import com.sandaha.server.util.Maps;
import com.sandaha.server.ws.SessionRegistry;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1")
public class HealthController {
    private final RecoveryService recovery;
    private final RoomManager rooms;
    private final SessionRegistry sessions;
    private final PersistQueue persistQueue;
    private final DbPersistWriter writer;
    private final JdbcTemplate jdbc;

    public HealthController(RecoveryService recovery, RoomManager rooms, SessionRegistry sessions,
                            PersistQueue persistQueue, DbPersistWriter writer, JdbcTemplate jdbc) {
        this.recovery = recovery;
        this.rooms = rooms;
        this.sessions = sessions;
        this.persistQueue = persistQueue;
        this.writer = writer;
        this.jdbc = jdbc;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Maps.map(
                "ok", true,
                "ready", recovery.isReady(),
                "recoveredRooms", recovery.recoveredRooms(),
                "rooms", rooms.roomCount(),
                "waitingRooms", rooms.waitingCount(),
                "online", sessions.onlineCount(),
                "persistQueue", persistQueue.size(),
                "persistEvents", writer.eventsWritten(),
                "persistErrors", writer.errors(),
                "ts", System.currentTimeMillis());
    }

    @GetMapping("/rule-profiles")
    public List<Map<String, Object>> ruleProfiles() {
        return jdbc.queryForList("SELECT profile_id AS \"profileId\", name, json_body::text AS \"jsonBody\", version FROM t_rule_profile WHERE status = 1");
    }

    @GetMapping("/config/client")
    public Map<String, Object> clientConfig() {
        return Maps.map("minVersion", "0.1.0", "notice", "欢迎体验三打哈 · 湖湘夜色牌桌", "serverTs", System.currentTimeMillis());
    }
}
