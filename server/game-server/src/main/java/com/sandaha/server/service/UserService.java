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
                jdbc.update("UPDATE t_user SET nickname = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", nick, u.id());
                return new User(u.id(), u.username(), nick, u.coin());
            }
            return u;
        }
        String nick = (nickname == null || nickname.isBlank()) ? "玩家" + Math.abs(username.hashCode() % 10000)
                : (nickname.length() > 24 ? nickname.substring(0, 24) : nickname);
        jdbc.update("INSERT INTO t_user (username, nickname, coin) VALUES (?, ?, 1000) ON CONFLICT (username) DO NOTHING",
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
        jdbc.update("INSERT INTO t_user (username, nickname, coin) VALUES (?, ?, 1000) ON CONFLICT (username) DO NOTHING",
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

    public void ensureDefaultRuleProfile() {
        String json = """
                {"profileId":"hunan_standard","displayName":"湖南标准","version":1,
                 "bid":{"start":80,"step":5,"min":5,"rounds":1,
                        "forceBidWhenManyTrump":{"enabled":true,"trumpCount":7,"maxBid":70}},
                 "trump":{"allowNoTrump":true,"noTrumpOrder":"JOKER_7_2"},
                 "throwRule":{"onlyTrump":true,"failPolicy":"REJECT"},
                 "undercut":{"requireTrump":true,"single":1,"pair":2,"tractorPerPair":2,"throw":1},
                 "settleTable":"standard_v1","baseStake":10}
                """;
        jdbc.update("INSERT INTO t_rule_profile (profile_id, name, json_body) " +
                "VALUES ('hunan_standard', '湖南标准', CAST(? AS jsonb)) ON CONFLICT (profile_id, version) DO UPDATE " +
                "SET json_body=jsonb_set(t_rule_profile.json_body, '{throwRule,failPolicy}', excluded.json_body #> '{throwRule,failPolicy}') " +
                "WHERE t_rule_profile.json_body #>> '{throwRule,failPolicy}' = 'DOWNGRADE_MIN_UNIT'", json);
    }
}
