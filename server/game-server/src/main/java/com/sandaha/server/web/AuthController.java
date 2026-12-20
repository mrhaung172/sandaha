package com.sandaha.server.web;

import com.sandaha.server.service.AuthService;
import com.sandaha.server.service.UserService;
import com.sandaha.server.util.Maps;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    public record LoginRequest(String username) {}

    private final AuthService auth;
    private final UserService users;

    public AuthController(AuthService auth, UserService users) {
        this.auth = auth;
        this.users = users;
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, Object>> login(@RequestBody(required = false) LoginRequest req,
                                                     HttpServletResponse resp) {
        String raw = req == null ? null : req.username();
        String username = raw == null ? "" : raw.trim();
        if (username.isEmpty()) {
            return ResponseEntity.badRequest().body(Maps.map("ok", false, "msg", "请输入用户名"));
        }
        if (username.length() > 64) {
            return ResponseEntity.badRequest().body(Maps.map("ok", false, "msg", "用户名最多 64 个字符"));
        }
        try {
            UserService.User user = users.loginByUsername(username);
            String token = auth.issueToken(user.id());
            ResponseCookie cookie = ResponseCookie.from(AuthService.COOKIE_NAME, token)
                    .httpOnly(true)
                    .path("/")
                    .maxAge(Duration.ofSeconds(AuthService.COOKIE_MAX_AGE_SECONDS))
                    .sameSite("Lax")
                    .build();
            resp.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
            return ResponseEntity.ok(Maps.map("ok", true, "token", token, "user", userView(user)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Maps.map("ok", false, "msg", e.getMessage()));
        }
    }

    @GetMapping("/me")
    public Map<String, Object> me(HttpServletRequest req) {
        String token = auth.tokenFromRequest(req);
        UserService.User user = auth.userByToken(token);
        if (user == null) {
            return Maps.map("ok", true, "authenticated", false);
        }
        return Maps.map("ok", true, "authenticated", true, "token", token, "user", userView(user));
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(HttpServletResponse resp) {
        ResponseCookie cookie = ResponseCookie.from(AuthService.COOKIE_NAME, "")
                .httpOnly(true)
                .path("/")
                .maxAge(0)
                .sameSite("Lax")
                .build();
        resp.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return Maps.map("ok", true);
    }

    private static Map<String, Object> userView(UserService.User u) {
        return Maps.map("id", u.id(), "username", u.username(), "nickname", u.nickname(), "coin", u.coin());
    }
}
