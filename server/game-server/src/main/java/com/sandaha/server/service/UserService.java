package com.sandaha.server.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Service
public class UserService {
    public record User(long id, String username, String nickname, long coin) {}

    private final JdbcTemplate jdbc;

    public UserService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public User findById(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, username, nickname, coin FROM t_user WHERE id = ?", id);
        if (rows.isEmpty()) return null;
        Map<String, Object> r = rows.get(0);
        return new User(((Number) r.get("id")).longValue(), (String) r.get("username"),
                (String) r.get("nickname"), ((Number) r.get("coin")).longValue());
    }

    public User findOrCreateGuest(String deviceId, String nickname) {
        String username = deviceId == null || deviceId.isBlank() ? "guest_" + System.nanoTime() : deviceId.trim();
        if (username.length() > 60) username = username.substring(0, 60);
        User u = findByUsername(username);
        if (u != null) {
            if (nickname != null && !nickname.isBlank() && !nickname.equals(u.nickname())) {
                String nick = nickname.length() > 24 ? nickname.substring(0, 24) : nickname;
                jdbc.update("UPDATE t_user SET nickname = ? WHERE id = ?", nick, u.id());
                return new User(u.id(), u.username(), nick, u.coin());
            }
            return u;
        }
        String nick = (nickname == null || nickname.isBlank()) ? "玩家" + Math.abs(username.hashCode() % 10000)
                : (nickname.length() > 24 ? nickname.substring(0, 24) : nickname);
        jdbc.update("INSERT IGNORE INTO t_user (username, nickname, coin, exp, level, status, created_at, updated_at) VALUES (?, ?, 1000, 0, 1, 0, NOW(3), NOW(3))",
                username, nick);
        return findByUsername(username);
    }

    /** 用户名登录：不存在则自动创建，昵称默认与用户名一致（不做格式限制，仅校验非空与存储上限）。 */
    public User loginByUsername(String rawUsername) {
        String username = rawUsername == null ? "" : rawUsername.trim();
        if (username.isEmpty()) throw new IllegalArgumentException("请输入用户名");
        if (username.length() > 64) throw new IllegalArgumentException("用户名最多 64 个字符");
        User u = findByUsername(username);
        if (u != null) return u;
        String nick = username.length() > 64 ? username.substring(0, 64) : username;
        jdbc.update("INSERT IGNORE INTO t_user (username, nickname, coin, exp, level, status, created_at, updated_at) VALUES (?, ?, 1000, 0, 1, 0, NOW(3), NOW(3))",
                username, nick);
        u = findByUsername(username);
        if (u == null) throw new IllegalStateException("创建用户失败");
        return u;
    }

    private User findByUsername(String username) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, username, nickname, coin FROM t_user WHERE username = ?", username);
        if (rows.isEmpty()) return null;
        Map<String, Object> r = rows.get(0);
        return new User(((Number) r.get("id")).longValue(), (String) r.get("username"),
                (String) r.get("nickname"), ((Number) r.get("coin")).longValue());
    }

    public void ensureSchema() {
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS t_room_score_history (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  user_id BIGINT UNSIGNED NOT NULL,
                  room_id VARCHAR(40) NOT NULL,
                  room_code VARCHAR(16) NOT NULL DEFAULT '',
                  game_id VARCHAR(40) NOT NULL,
                  round_no INT NOT NULL DEFAULT 1,
                  seat TINYINT NOT NULL DEFAULT 0,
                  delta INT NOT NULL DEFAULT 0,
                  score_after INT NOT NULL DEFAULT 0,
                  base_stake INT NOT NULL DEFAULT 10,
                  is_dealer TINYINT(1) NOT NULL DEFAULT 0,
                  bid_score INT NOT NULL DEFAULT 0,
                  xian_score INT NOT NULL DEFAULT 0,
                  grade VARCHAR(32) NOT NULL DEFAULT '',
                  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
                  PRIMARY KEY (id),
                  UNIQUE KEY uk_room_score_game_user (game_id, user_id),
                  KEY idx_room_score_user_time (user_id, created_at),
                  KEY idx_room_score_user_room (user_id, room_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
                """);
        // 对局记录补充座位昵称（AI/玩家），旧库无损升级
        try {
            Integer hasCol = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() " +
                            "AND TABLE_NAME = 't_game_record' AND COLUMN_NAME = 'nickname'", Integer.class);
            if (hasCol != null && hasCol == 0) {
                jdbc.execute("ALTER TABLE t_game_record ADD COLUMN nickname VARCHAR(64) NOT NULL DEFAULT '' AFTER user_id");
            }
        } catch (Exception e) {
            System.err.println("[schema] ensure t_game_record.nickname failed: " + e.getMessage());
        }
    }

    public void ensureDefaultRuleProfile() {
        String json = """
                {"profileId":"hunan_standard","displayName":"湖南标准","version":1,
                 "bid":{"start":80,"step":5,"min":5,"rounds":1,
                        "forceBidWhenManyTrump":{"enabled":true,"trumpCount":7,"maxBid":70}},
                 "trump":{"allowNoTrump":true,"noTrumpOrder":"JOKER_7_2"},
                 "throwRule":{"onlyTrump":true,"failPolicy":"DOWNGRADE_MIN_UNIT"},
                 "undercut":{"requireTrump":true,"single":1,"pair":2,"tractorPerPair":2,"throw":1},
                 "settleTable":"standard_v1","baseStake":10}
                """;
        jdbc.update("INSERT IGNORE INTO t_rule_profile (profile_id, name, json_body, version, status, created_at) VALUES ('hunan_standard', '湖南标准', CAST(? AS JSON), 1, 1, NOW(3))", json);
    }
}
