package com.sandaha.server.web;

import com.sandaha.server.service.GateService;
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
@RequestMapping("/api/v1/gate")
public class GateController {
    public record VerifyRequest(String password, String challengeId, Boolean clicked,
                                Long pressMs, Long elapsedMs) {}

    private final GateService gate;

    public GateController(GateService gate) {
        this.gate = gate;
    }

    @GetMapping("/status")
    public Map<String, Object> status(HttpServletRequest req) {
        if (gate.isPassed(req)) {
            return Maps.map("ok", true, "passed", true);
        }
        GateService.Challenge c = gate.newChallenge();
        return Maps.map("ok", true, "passed", false,
                "challenge", Maps.map("id", c.id(), "issuedAt", c.issuedAt()));
    }

    @PostMapping("/verify")
    public ResponseEntity<Map<String, Object>> verify(@RequestBody(required = false) VerifyRequest body,
                                                      HttpServletRequest req,
                                                      HttpServletResponse resp) {
        String password = body == null ? null : body.password();
        String challengeId = body == null ? null : body.challengeId();
        boolean clicked = body != null && Boolean.TRUE.equals(body.clicked());
        long pressMs = body == null || body.pressMs() == null ? 0 : body.pressMs();
        long elapsedMs = body == null || body.elapsedMs() == null ? 0 : body.elapsedMs();
        GateService.VerifyOutcome out = gate.verify(clientIp(req), password, challengeId, clicked, pressMs, elapsedMs);
        if (!out.ok()) {
            Map<String, Object> m = Maps.map("ok", false, "msg", out.msg());
            if (out.nextChallenge() != null) {
                m.put("challenge", Maps.map("id", out.nextChallenge().id(), "issuedAt", out.nextChallenge().issuedAt()));
            }
            return ResponseEntity.status(401).body(m);
        }
        ResponseCookie cookie = ResponseCookie.from(GateService.COOKIE_NAME, gate.issueToken())
                .httpOnly(true)
                .path("/")
                .maxAge(Duration.ofSeconds(GateService.COOKIE_MAX_AGE_SECONDS))
                .sameSite("Lax")
                .build();
        resp.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return ResponseEntity.ok(Maps.map("ok", true, "passed", true));
    }

    private static String clientIp(HttpServletRequest req) {
        String remote = req.getRemoteAddr();
        // 仅当请求来自本机反向代理时才采信 X-Forwarded-For，并取最后一跳（代理追加的真实地址），
        // 避免客户端伪造首段 IP 绕过门禁失败限速。
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank() && isLoopback(remote)) {
            String[] parts = xff.split(",");
            for (int i = parts.length - 1; i >= 0; i--) {
                String ip = parts[i].trim();
                if (!ip.isEmpty()) return ip;
            }
        }
        return remote;
    }

    private static boolean isLoopback(String ip) {
        return "127.0.0.1".equals(ip) || "::1".equals(ip) || "0:0:0:0:0:0:0:1".equals(ip);
    }
}
