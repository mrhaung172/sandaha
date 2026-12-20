package com.sandaha.server.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.sandaha.server.config.AppConfig;
import com.sandaha.server.config.AppProperties;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/** 全站访问密码门禁：签名 Cookie + 一次性人机确认挑战 + 按 IP 限速。 */
@Service
public class GateService {
    public static final String COOKIE_NAME = "sd_gate";
    public static final long COOKIE_MAX_AGE_SECONDS = 365L * 24 * 3600;
    private static final long TTL_MS = COOKIE_MAX_AGE_SECONDS * 1000L;
    private static final int MAX_FAILS = 10;
    private static final long LOCK_MS = 5 * 60 * 1000L;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final AppProperties props;
    private final String secret;
    private final Cache<String, Long> challenges = Caffeine.newBuilder()
            .maximumSize(50000)
            .expireAfterWrite(2, TimeUnit.MINUTES)
            .build();
    private final Cache<String, Attempt> attempts = Caffeine.newBuilder()
            .maximumSize(20000)
            .expireAfterWrite(10, TimeUnit.MINUTES)
            .build();

    public GateService(AppProperties props) {
        this.props = props;
        this.secret = props.getAuthSecret();
    }

    public static class Attempt {
        public int fails;
        public long lockedUntil;
    }

    public record Challenge(String id, long issuedAt) {}

    public record VerifyOutcome(boolean ok, String msg, Challenge nextChallenge) {}

    public boolean isEnabled() {
        return props.getGate().isEnabled();
    }

    public Challenge newChallenge() {
        String id = UUID.randomUUID().toString().replace("-", "");
        long now = System.currentTimeMillis();
        challenges.put(id, now);
        return new Challenge(id, now);
    }

    public String issueToken() {
        long exp = System.currentTimeMillis() + TTL_MS;
        byte[] nonce = new byte[6];
        RANDOM.nextBytes(nonce);
        String nonceHex = Base64.getUrlEncoder().withoutPadding().encodeToString(nonce);
        String payload = "gate." + exp + "." + nonceHex;
        String sig = AppConfig.hmac(payload, secret);
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString((payload + "." + sig).getBytes(StandardCharsets.UTF_8));
    }

    public boolean isValidToken(String token) {
        if (token == null || token.isBlank()) return false;
        try {
            String raw = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8);
            int dot = raw.lastIndexOf('.');
            if (dot <= 0) return false;
            String payload = raw.substring(0, dot);
            String sig = raw.substring(dot + 1);
            if (!MessageDigest.isEqual(sig.getBytes(StandardCharsets.UTF_8),
                    AppConfig.hmac(payload, secret).getBytes(StandardCharsets.UTF_8))) return false;
            String[] parts = payload.split("\\.");
            if (parts.length < 2 || !"gate".equals(parts[0])) return false;
            long exp = Long.parseLong(parts[1]);
            return System.currentTimeMillis() <= exp;
        } catch (Exception e) {
            return false;
        }
    }

    public String tokenFromRequest(HttpServletRequest req) {
        if (req == null) return null;
        Cookie[] cookies = req.getCookies();
        if (cookies == null) return null;
        for (Cookie c : cookies) {
            if (COOKIE_NAME.equals(c.getName()) && c.getValue() != null && !c.getValue().isBlank()) {
                return c.getValue();
            }
        }
        return null;
    }

    public boolean isPassed(HttpServletRequest req) {
        return !isEnabled() || isValidToken(tokenFromRequest(req));
    }

    public static String tokenFromCookieHeader(String header) {
        if (header == null || header.isBlank()) return null;
        for (String part : header.split(";")) {
            int eq = part.indexOf('=');
            if (eq <= 0) continue;
            if (!COOKIE_NAME.equals(part.substring(0, eq).trim())) continue;
            String val = part.substring(eq + 1).trim();
            return val.isEmpty() ? null : val;
        }
        return null;
    }

    public VerifyOutcome verify(String ip, String password, String challengeId,
                                boolean clicked, long pressMs, long elapsedMs) {
        if (!isEnabled()) return new VerifyOutcome(true, "", null);
        Attempt a = attempts.get(safeIp(ip), k -> new Attempt());
        synchronized (a) {
            long now = System.currentTimeMillis();
            if (a.lockedUntil > now) {
                long waitSec = Math.max(1, (a.lockedUntil - now + 999) / 1000);
                return new VerifyOutcome(false, "尝试过于频繁，请 " + waitSec + " 秒后再试", null);
            }
            Long issued = challengeId == null ? null : challenges.getIfPresent(challengeId);
            if (issued == null) {
                return new VerifyOutcome(false, "验证已过期，请重新确认真人", newChallenge());
            }
            challenges.invalidate(challengeId);
            boolean humanOk = clicked
                    && pressMs >= 30 && pressMs <= 15000
                    && elapsedMs >= 200 && elapsedMs <= 10 * 60 * 1000L
                    && now - issued >= 150;
            if (!humanOk) {
                a.fails++;
                if (a.fails >= MAX_FAILS) a.lockedUntil = now + LOCK_MS;
                return new VerifyOutcome(false, "请先点击“确认真人”后再提交", newChallenge());
            }
            String expected = props.getGate().getPassword() == null ? "" : props.getGate().getPassword();
            String actual = password == null ? "" : password;
            boolean pwOk = MessageDigest.isEqual(actual.getBytes(StandardCharsets.UTF_8),
                    expected.getBytes(StandardCharsets.UTF_8));
            if (!pwOk) {
                a.fails++;
                if (a.fails >= MAX_FAILS) {
                    a.lockedUntil = now + LOCK_MS;
                    return new VerifyOutcome(false, "密码错误次数过多，请 5 分钟后再试", newChallenge());
                }
                return new VerifyOutcome(false, "访问密码错误", newChallenge());
            }
            a.fails = 0;
            a.lockedUntil = 0;
            return new VerifyOutcome(true, "", null);
        }
    }

    private static String safeIp(String ip) {
        return ip == null || ip.isBlank() ? "unknown" : ip;
    }
}
