package com.sandaha.server.web;

import com.sandaha.server.service.GateService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** 未通过全站访问密码验证前，拦截除门禁接口外的所有请求（含 /ws 握手）。 */
@Component
public class GateFilter extends OncePerRequestFilter {
    private final GateService gate;

    public GateFilter(GateService gate) {
        this.gate = gate;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse resp, FilterChain chain)
            throws ServletException, IOException {
        if (!gate.isEnabled()) {
            chain.doFilter(req, resp);
            return;
        }
        String path = req.getRequestURI();
        if (path != null && path.startsWith("/api/v1/gate/")) {
            chain.doFilter(req, resp);
            return;
        }
        if (gate.isPassed(req)) {
            chain.doFilter(req, resp);
            return;
        }
        resp.setStatus(HttpServletResponse.SC_FORBIDDEN);
        resp.setContentType("application/json;charset=UTF-8");
        resp.setCharacterEncoding(StandardCharsets.UTF_8.name());
        resp.getWriter().write("{\"ok\":false,\"code\":40301,\"msg\":\"请先输入访问密码\"}");
    }
}
