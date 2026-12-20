package com.sandaha.server.service;

import com.sandaha.server.config.AppConfig;
import com.sandaha.server.config.AppProperties;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;

@Service
public class TokenService {
    private static final long TTL_MS = AuthService.COOKIE_MAX_AGE_SECONDS * 1000L;
    private final String secret;

    public TokenService(AppProperties props) {
        this.secret = props.getAuthSecret();
    }

    public String issue(long userId) {
        long exp = System.currentTimeMillis() + TTL_MS;
        String payload = userId + "." + exp;
        String sig = AppConfig.hmac(payload, secret);
        return Base64.getUrlEncoder().withoutPadding().encodeToString((payload + "." + sig).getBytes(StandardCharsets.UTF_8));
    }

    /** @return userId or -1 if invalid/expired */
    public long verify(String token) {
        if (token == null || token.isBlank()) return -1;
        try {
            String raw = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8);
            int dot = raw.lastIndexOf('.');
            if (dot <= 0) return -1;
            String payload = raw.substring(0, dot);
            String sig = raw.substring(dot + 1);
            if (!MessageDigest.isEqual(sig.getBytes(StandardCharsets.UTF_8),
                    AppConfig.hmac(payload, secret).getBytes(StandardCharsets.UTF_8))) return -1;
            int sep = payload.indexOf('.');
            if (sep < 0) return -1;
            long uid = Long.parseLong(payload.substring(0, sep));
            long exp = Long.parseLong(payload.substring(sep + 1));
            if (System.currentTimeMillis() > exp) return -1;
            return uid;
        } catch (Exception e) {
            return -1;
        }
    }
}
