package com.sandaha.server.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.util.Maps;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class SessionRegistry {
    private final Map<Long, UserSession> sessions = new ConcurrentHashMap<>();
    private final ObjectMapper mapper;
    private final int maxOnline;

    public SessionRegistry(ObjectMapper mapper, AppProperties props) {
        this.mapper = mapper;
        this.maxOnline = props.getMaxOnlineSessions();
    }

    public boolean register(UserSession us) {
        if (!sessions.containsKey(us.userId) && sessions.size() >= maxOnline) {
            return false;
        }
        UserSession old = sessions.put(us.userId, us);
        if (old != null && old.session != us.session) {
            sendRaw(old, Protocol.KICKED, "", Maps.map("reason", "账号在其他地方登录"));
            try {
                old.session.close(CloseStatus.NORMAL);
            } catch (Exception ignored) {
            }
        }
        return true;
    }

    public void remove(long userId, String sessionId) {
        sessions.computeIfPresent(userId, (k, v) -> v.session.getId().equals(sessionId) ? null : v);
    }

    public UserSession get(long userId) {
        return sessions.get(userId);
    }

    public int onlineCount() {
        return sessions.size();
    }

    public void send(long userId, int cmd, String roomId, Map<String, Object> data) {
        UserSession us = sessions.get(userId);
        if (us == null) return;
        // 房间内广播只发给当前已绑定到该房间的会话，避免退房后旧房间事件串到新房间/大厅
        if (roomId != null && !roomId.isEmpty()) {
            String current = us.roomId;
            if (current == null || !current.equals(roomId)) return;
        }
        sendRaw(us, cmd, roomId, data);
    }

    public void sendError(long userId, String roomId, int reqSeq, int code, String msg) {
        send(userId, Protocol.ERROR, roomId, Maps.map("code", code, "msg", msg, "reqSeq", reqSeq));
    }

    /** 将指定用户移出房间绑定并发送通知（踢人/解散） */
    public boolean notifyAndUnbind(long userId, String roomId, int cmd, Map<String, Object> data) {
        UserSession us = sessions.get(userId);
        if (us == null) return false;
        if (roomId != null && roomId.equals(us.roomId)) us.roomId = null;
        sendRaw(us, cmd, roomId == null ? "" : roomId, data);
        return true;
    }

    /** 通知并解绑房间内所有会话（解散房间） */
    public void notifyRoomAndUnbind(String roomId, int cmd, Map<String, Object> data) {
        if (roomId == null) return;
        for (UserSession us : sessions.values()) {
            if (roomId.equals(us.roomId)) {
                us.roomId = null;
                sendRaw(us, cmd, roomId, data);
            }
        }
    }

    public void sendRaw(UserSession us, int cmd, String roomId, Map<String, Object> data) {
        try {
            Map<String, Object> env = Maps.map(
                    "v", 1, "cmd", cmd, "seq", 0, "roomId", roomId == null ? "" : roomId,
                    "ts", System.currentTimeMillis(), "data", data);
            String json = mapper.writeValueAsString(env);
            synchronized (us.session) {
                if (us.session.isOpen()) us.session.sendMessage(new TextMessage(json));
            }
        } catch (Exception e) {
            System.err.println("[ws] send failed uid=" + us.userId + ": " + e.getMessage());
        }
    }

    public void sendRawSession(WebSocketSession raw, ObjectMapper mapper, int cmd, String roomId, Map<String, Object> data) {
        try {
            if (raw != null && raw.isOpen()) {
                Map<String, Object> env = Maps.map(
                        "v", 1, "cmd", cmd, "seq", 0, "roomId", roomId == null ? "" : roomId,
                        "ts", System.currentTimeMillis(), "data", data);
                synchronized (raw) {
                    raw.sendMessage(new TextMessage(mapper.writeValueAsString(env)));
                }
            }
        } catch (Exception e) {
            System.err.println("[ws] raw send failed: " + e.getMessage());
        }
    }
}
