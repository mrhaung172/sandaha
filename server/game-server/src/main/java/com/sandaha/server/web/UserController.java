package com.sandaha.server.web;

import com.sandaha.server.service.AuthService;
import com.sandaha.server.service.UserService;
import com.sandaha.server.util.Maps;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {
    private final AuthService auth;
    private final JdbcTemplate jdbc;

    public UserController(AuthService auth, JdbcTemplate jdbc) {
        this.auth = auth;
        this.jdbc = jdbc;
    }

    /** 当前登录用户在每个房间的积分历史（按房间分组，组内按时间倒序） */
    @GetMapping("/me/room-scores")
    public ResponseEntity<Map<String, Object>> myRoomScores(HttpServletRequest req) {
        UserService.User user = auth.userByToken(auth.tokenFromRequest(req));
        if (user == null) {
            return ResponseEntity.status(401).body(Maps.map("ok", false, "msg", "请先登录"));
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT room_id, room_code, base_stake, game_id, round_no, seat, delta, score_after, " +
                        "is_dealer, bid_score, xian_score, grade, " +
                        "CAST(EXTRACT(EPOCH FROM created_at) * 1000 AS bigint) AS played_at " +
                        "FROM t_room_score_history WHERE user_id = ? " +
                        "ORDER BY created_at DESC, id DESC LIMIT 600", user.id());
        Map<String, Map<String, Object>> groups = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) {
            String roomId = str(r.get("room_id"));
            Map<String, Object> g = groups.get(roomId);
            if (g == null) {
                g = Maps.map(
                        "roomId", roomId,
                        "gameType", str(r.get("grade")).startsWith("PAOHUZI_") ? "paohuzi" : "sandaha",
                        "roomCode", str(r.get("room_code")),
                        "baseStake", intOf(r.get("base_stake"), 10),
                        "totalScore", intOf(r.get("score_after"), 0),
                        "rounds", 0,
                        "lastPlayedAt", longOf(r.get("played_at")),
                        "records", new ArrayList<Map<String, Object>>());
                groups.put(roomId, g);
            }
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> recs = (List<Map<String, Object>>) g.get("records");
            recs.add(Maps.map(
                    "gameId", str(r.get("game_id")),
                    "roundNo", intOf(r.get("round_no"), 1),
                    "seat", intOf(r.get("seat"), 0),
                    "delta", intOf(r.get("delta"), 0),
                    "scoreAfter", intOf(r.get("score_after"), 0),
                    "isDealer", Boolean.TRUE.equals(r.get("is_dealer")),
                    "bidScore", intOf(r.get("bid_score"), 0),
                    "xianScore", intOf(r.get("xian_score"), 0),
                    "grade", str(r.get("grade")),
                    "playedAt", longOf(r.get("played_at"))));
            g.put("rounds", recs.size());
        }
        // 每个房间对应的全部座位玩家（含 AI）及其本房累计输赢
        List<String> roomIds = new ArrayList<>(groups.keySet());
        if (!roomIds.isEmpty()) {
            String placeholders = String.join(",", java.util.Collections.nCopies(roomIds.size(), "?"));
            List<Map<String, Object>> seatRows = jdbc.queryForList(
                    "SELECT g.room_id, g.seat, g.user_id, " +
                            "COALESCE(NULLIF(g.nickname, ''), u.nickname, '') AS nickname, g.coin_delta " +
                            "FROM t_game_record g LEFT JOIN t_user u ON u.id = g.user_id " +
                            "WHERE g.room_id IN (" + placeholders + ") ORDER BY g.id ASC",
                    roomIds.toArray());
            Map<String, Map<String, Map<String, Object>>> roomPlayers = new LinkedHashMap<>();
            for (Map<String, Object> row : seatRows) {
                String roomId = str(row.get("room_id"));
                if (!groups.containsKey(roomId)) continue;
                long userId = longOf(row.get("user_id"));
                boolean robot = userId <= 0;
                int seat = intOf(row.get("seat"), 0);
                String key = robot ? "s" + seat : "u" + userId;
                Map<String, Object> p = roomPlayers.computeIfAbsent(roomId, k -> new LinkedHashMap<>()).get(key);
                if (p == null) {
                    p = Maps.map(
                            "key", key,
                            "userId", userId,
                            "seat", seat,
                            "nickname", robot ? "AI" + (seat + 1) : "玩家",
                            "isMe", !robot && userId == user.id(),
                            "isRobot", robot,
                            "totalScore", 0,
                            "rounds", 0);
                    roomPlayers.get(roomId).put(key, p);
                }
                String nick = str(row.get("nickname"));
                if (!nick.isEmpty()) p.put("nickname", nick);
                p.put("totalScore", intOf(p.get("totalScore"), 0) + intOf(row.get("coin_delta"), 0));
                p.put("rounds", intOf(p.get("rounds"), 0) + 1);
            }
            for (Map.Entry<String, Map<String, Object>> e : groups.entrySet()) {
                Map<String, Map<String, Object>> players = roomPlayers.get(e.getKey());
                List<Map<String, Object>> list = new ArrayList<>();
                if (players != null) {
                    list.addAll(players.values());
                    list.sort((a, b) -> {
                        boolean am = Boolean.TRUE.equals(a.get("isMe"));
                        boolean bm = Boolean.TRUE.equals(b.get("isMe"));
                        if (am != bm) return am ? -1 : 1;
                        int sc = Integer.compare(intOf(b.get("totalScore"), 0), intOf(a.get("totalScore"), 0));
                        if (sc != 0) return sc;
                        return Integer.compare(intOf(a.get("seat"), 0), intOf(b.get("seat"), 0));
                    });
                }
                e.getValue().put("players", list);
            }
        }
        return ResponseEntity.ok(Maps.map("ok", true, "rooms", new ArrayList<>(groups.values())));
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static int intOf(Object o, int def) {
        return o instanceof Number n ? n.intValue() : def;
    }

    private static long longOf(Object o) {
        return o instanceof Number n ? n.longValue() : 0L;
    }
}
