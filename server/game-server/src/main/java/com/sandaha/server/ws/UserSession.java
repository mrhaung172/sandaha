package com.sandaha.server.ws;

import org.springframework.web.socket.WebSocketSession;

public class UserSession {
    public long userId;
    public String nickname;
    public final WebSocketSession session;
    public volatile String roomId;
    public String cookieToken;
    public long connectedAt = System.currentTimeMillis();

    public UserSession(WebSocketSession session) {
        this.session = session;
    }
}
