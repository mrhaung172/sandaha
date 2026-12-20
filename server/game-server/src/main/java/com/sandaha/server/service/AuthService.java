package com.sandaha.server.service;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;

@Service
public class AuthService {
    public static final String COOKIE_NAME = "sd_token";
    public static final long COOKIE_MAX_AGE_SECONDS = 365L * 24 * 3600;

    private final TokenService tokens;
    private final UserService users;

    public AuthService(TokenService tokens, UserService users) {
        this.tokens = tokens;
        this.users = users;
    }

    public String issueToken(long userId) {
        return tokens.issue(userId);
    }

    public UserService.User userByToken(String token) {
        long uid = tokens.verify(token);
        return uid > 0 ? users.findById(uid) : null;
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

    /** 从 WebSocket 握手 Cookie 头中提取登录 token */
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
}
