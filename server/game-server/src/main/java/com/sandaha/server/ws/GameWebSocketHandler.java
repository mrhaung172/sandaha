package com.sandaha.server.ws;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.common.RuleException;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.room.RecoveryService;
import com.sandaha.server.room.RoomActor;
import com.sandaha.server.room.RoomManager;
import com.sandaha.server.service.AuthService;
import com.sandaha.server.service.UserService;
import com.sandaha.server.util.Maps;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class GameWebSocketHandler extends TextWebSocketHandler {
    private final ObjectMapper mapper;
    private final SessionRegistry sessions;
    private final AuthService authService;
    private final UserService userService;
    private final RoomManager roomManager;
    private final RecoveryService recoveryService;
    private final AppProperties props;
    private final Map<String, UserSession> pending = new ConcurrentHashMap<>();

    public GameWebSocketHandler(ObjectMapper mapper, SessionRegistry sessions, AuthService authService,
                                UserService userService, RoomManager roomManager,
                                RecoveryService recoveryService, AppProperties props) {
        this.mapper = mapper;
        this.sessions = sessions;
        this.authService = authService;
        this.userService = userService;
        this.roomManager = roomManager;
        this.recoveryService = recoveryService;
        this.props = props;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) {
        WebSocketSession decorated = new ConcurrentWebSocketSessionDecorator(raw, 5000, 256 * 1024);
        UserSession us = new UserSession(decorated);
        us.cookieToken = AuthService.tokenFromCookieHeader(raw.getHandshakeHeaders().getFirst(HttpHeaders.COOKIE));
        pending.put(raw.getId(), us);
    }

    @Override
    protected void handleTextMessage(WebSocketSession raw, TextMessage message) {
        UserSession us = pending.get(raw.getId());
        if (us == null) return;
        int cmd = 0;
        int seq = 0;
        try {
            JsonNode root = mapper.readTree(message.getPayload());
            cmd = root.path("cmd").asInt();
            seq = root.path("seq").asInt(0);
            String roomId = root.path("roomId").asText("");
            Map<String, Object> data = root.path("data").isObject()
                    ? mapper.convertValue(root.path("data"), Map.class) : new java.util.LinkedHashMap<>();
            if (cmd == Protocol.PING) {
                reply(us, Protocol.PONG, roomId, Maps.map("serverTs", System.currentTimeMillis(), "clientTs", data.get("clientTs")));
                return;
            }
            if (cmd == Protocol.LOGIN) {
                handleLogin(us, seq, data);
                return;
            }
            if (us.userId <= 0) {
                reply(us, Protocol.ERROR, roomId, Maps.map("code", 10001, "msg", "未登录", "reqSeq", seq));
                return;
            }
            if (!recoveryService.isReady()) {
                reply(us, Protocol.ERROR, roomId, Maps.map("code", 50000, "msg", "服务启动恢复中，请稍后重试", "reqSeq", seq));
                return;
            }
            handleCommand(us, cmd, seq, roomId, data);
        } catch (RuleException e) {
            if (us.userId > 0) sessions.sendError(us.userId, "", seq, e.getCode(), e.getMessage());
            else reply(us, Protocol.ERROR, "", Maps.map("code", e.getCode(), "msg", e.getMessage(), "reqSeq", seq));
        } catch (Exception e) {
            System.err.println("[ws] handle cmd=" + cmd + " error: " + e);
            e.printStackTrace();
            if (us.userId > 0) sessions.sendError(us.userId, "", seq, 50000, "服务器内部错误");
            else reply(us, Protocol.ERROR, "", Maps.map("code", 50000, "msg", "服务器内部错误", "reqSeq", seq));
        }
    }

    private void reply(UserSession us, int cmd, String roomId, Map<String, Object> data) {
        sessions.sendRawSession(us.session, mapper, cmd, roomId, data);
    }

    private void handleLogin(UserSession us, int seq, Map<String, Object> data) {
        if (!recoveryService.isReady()) {
            reply(us, Protocol.ERROR, "", Maps.map("code", 50000, "msg", "服务启动恢复中，请稍后重试", "reqSeq", seq));
            try {
                us.session.close(CloseStatus.NORMAL);
            } catch (Exception ignored) {
            }
            return;
        }
        String token = str(data, "token", null);
        if (token == null || token.isBlank()) token = us.cookieToken;
        String resumeRoomId = str(data, "resumeRoomId", null);
        UserService.User user = authService.userByToken(token);
        if (user == null) {
            reply(us, Protocol.ERROR, "", Maps.map("code", 10001, "msg", "请先登录", "reqSeq", seq));
            return;
        }
        us.userId = user.id();
        us.nickname = user.nickname();
        if (!sessions.register(us)) {
            reply(us, Protocol.ERROR, "", Maps.map("code", 10006, "msg", "在线人数已达上限，请稍后重试", "reqSeq", seq));
            try {
                us.session.close(CloseStatus.NORMAL);
            } catch (Exception ignored) {
            }
            return;
        }
        String newToken = authService.issueToken(user.id());
        Map<String, Object> login = Maps.map("reqSeq", seq, "token", newToken, "userId", user.id(),
                "nickname", user.nickname(), "coin", user.coin());
        RoomActor resume = null;
        if (resumeRoomId != null && !resumeRoomId.isBlank()) {
            RoomActor room = roomManager.get(resumeRoomId);
            if (room != null && room.hasUser(user.id()) && !"ABORTED".equals(room.getStatus())) {
                resume = room;
                us.roomId = resumeRoomId;
            }
            login.put("resumed", resume != null);
        }
        reply(us, Protocol.LOGIN_OK, "", login);
        if (resume != null) resume.onUserOnline(user.id());
    }

    @SuppressWarnings("unchecked")
    private void handleCommand(UserSession us, int cmd, int seq, String roomId, Map<String, Object> data) {
        long uid = us.userId;
        switch (cmd) {
            case Protocol.CREATE_ROOM -> {
                String gameType = str(data, "gameType", "sandaha");
                if (!gameType.equals("sandaha") && !gameType.equals("paohuzi")) throw new RuleException(20005, "玩法暂未开放");
                // 一个人可自由进出多个房间：若还在其他等待/已结束房间，先自动退出旧房间
                if (us.roomId != null && !us.roomId.isBlank()) {
                    RoomActor old = roomManager.get(us.roomId);
                    if (old != null && old.hasUser(uid)) {
                        if ("PLAYING".equals(old.getStatus())) {
                            throw new RuleException(20005, "你正在对局中，请先结束或退出当前对局");
                        }
                        old.handleLeave(uid, -1);
                    }
                    us.roomId = null;
                }
                int baseStake = intVal(data, "baseStake", 10);
                if (baseStake < 1 || baseStake > 1000) baseStake = 10;
                int aiSeats = Math.max(0, Math.min(3, intVal(data, "aiSeats", 0)));
                String aiLevel = str(data, "aiLevel", "L1");
                boolean fillAi = boolVal(data, "fillAi", aiSeats > 0);
                boolean autoStart = boolVal(data, "autoStart", aiSeats >= 3);
                UserService.User user = userService.findById(uid);
                if (user == null) throw new RuleException(10001, "用户不存在，请重新登录");
                RoomActor room = roomManager.createRoom(user, baseStake, aiSeats, aiLevel, fillAi, gameType,
                        boolVal(data, "redBlack", true));
                us.roomId = room.roomId;
                sendAck(us, seq);
                room.onUserOnline(uid);
                if (autoStart) room.startIfReady(0, -1, true);
            }
            case Protocol.JOIN_ROOM -> {
                String code = str(data, "roomCode", str(data, "code", str(data, "roomId", roomId)));
                UserService.User user = userService.findById(uid);
                if (user == null) throw new RuleException(10001, "用户不存在，请重新登录");
                // 若已在其他房间且处于等待/结束阶段，先退出旧房间
                if (us.roomId != null && !us.roomId.isBlank()) {
                    RoomActor old = roomManager.get(us.roomId);
                    if (old != null && old.hasUser(uid) && !old.roomId.equals(code) && !old.roomCode.equals(code)) {
                        String oldStatus = old.getStatus();
                        if ("PLAYING".equals(oldStatus)) throw new RuleException(20005, "你正在对局中，请先结束或退出当前对局");
                        old.handleLeave(uid, -1);
                    }
                }
                RoomActor room = roomManager.joinRoom(user, code);
                us.roomId = room.roomId;
                sendAck(us, seq);
                room.onUserOnline(uid);
            }
            case Protocol.START_GAME -> {
                RoomActor room = requireRoom(us, data);
                room.handleStartGame(uid, seq);
            }
            case Protocol.READY -> {
                RoomActor room = requireRoom(us, data);
                room.handleReady(uid, boolVal(data, "ready", true), seq);
            }
            case Protocol.KICK_PLAYER -> {
                RoomActor room = requireRoom(us, data);
                room.handleKick(uid, intVal(data, "seat", -1), seq);
            }
            case Protocol.DISSOLVE_ROOM -> {
                RoomActor room = requireRoom(us, data);
                room.handleDissolve(uid, seq);
            }
            case Protocol.DELETE_ROOM -> {
                String code = str(data, "roomCode", str(data, "roomId", ""));
                RoomActor room = roomManager.findByCodeOrId(code);
                if (room == null) throw new RuleException(20001, "房间不存在或已删除");
                room.handleDeleteRoom(uid, seq);
            }
            case Protocol.RESET_SCORES -> {
                RoomActor room = requireRoom(us, data);
                room.handleResetScores(uid, seq);
            }
            case Protocol.LEAVE_ROOM -> {
                // 幂等离开/强制放弃：结束当前对局或移除座位
                RoomActor room = roomFrom(us, data);
                sendAck(us, seq);
                us.roomId = null;
                if (room != null && room.hasUser(uid)) room.handleLeave(uid, -1);
            }
            case Protocol.DETACH_ROOM -> {
                // 暂离：只解绑连接，保留房间与对局，玩家可在大厅点击“继续对局”回来
                RoomActor room = requireRoom(us, data);
                sendAck(us, seq);
                us.roomId = null;
                room.handleDetach(uid);
            }
            case Protocol.GET_SNAPSHOT -> {
                RoomActor room = roomFrom(us, data);
                if (room == null) {
                    sendError(us, seq, 20001, "房间不存在");
                    return;
                }
                us.roomId = room.roomId;
                room.handleGetSnapshot(uid, seq);
            }
            case Protocol.BID -> {
                RoomActor room = requireRoom(us, data);
                room.handleBid(uid, intVal(data, "score", 0), seq);
            }
            case Protocol.DECLARE_TRUMP -> {
                RoomActor room = requireRoom(us, data);
                room.handleDeclare(uid, str(data, "trump", null), seq);
            }
            case Protocol.BURY_CARDS -> {
                RoomActor room = requireRoom(us, data);
                room.handleBury(uid, toIntList(data.get("cardIds")), seq);
            }
            case Protocol.PLAY_CARDS -> {
                RoomActor room = requireRoom(us, data);
                room.handlePlay(uid, toIntList(data.get("cardIds")), seq);
            }
            case Protocol.PAOHUZI_ACTION -> requireRoom(us, data).handlePaohuzi(uid,
                    str(data, "gameId", ""), intVal(data, "step", -1), intVal(data, "choice", -1), seq);
            case Protocol.SURRENDER -> {
                RoomActor room = requireRoom(us, data);
                room.handleSurrender(uid, seq);
            }
            case Protocol.TRUSTEE -> {
                RoomActor room = requireRoom(us, data);
                room.handleTrustee(uid, boolVal(data, "auto", true), seq);
            }
            default -> sendError(us, seq, 10003, "未知命令: " + cmd);
        }
    }

    private RoomActor roomFrom(UserSession us, Map<String, Object> data) {
        String rid = us.roomId;
        if ((rid == null || rid.isBlank()) && data != null) {
            Object r = data.get("roomId");
            if (r != null) rid = String.valueOf(r);
        }
        return roomManager.get(rid);
    }

    private RoomActor requireRoom(UserSession us, Map<String, Object> data) {
        RoomActor room = roomFrom(us, data);
        if (room == null) throw new RuleException(20001, "房间不存在或已解散");
        if (!room.hasUser(us.userId)) throw new RuleException(20004, "你不在该房间中");
        us.roomId = room.roomId;
        return room;
    }

    private void sendAck(UserSession us, int seq) {
        sessions.sendRaw(us, Protocol.ACK, "", Maps.map("reqSeq", seq, "ok", true));
    }

    private void sendError(UserSession us, int seq, int code, String msg) {
        sessions.sendError(us.userId, "", seq, code, msg);
    }

    private static String str(Map<String, Object> m, String k, String def) {
        if (m == null) return def;
        Object v = m.get(k);
        return v == null ? def : String.valueOf(v);
    }

    private static int intVal(Map<String, Object> m, String k, int def) {
        if (m == null) return def;
        Object v = m.get(k);
        if (v instanceof Number n) return n.intValue();
        try {
            return v == null ? def : Integer.parseInt(String.valueOf(v));
        } catch (Exception e) {
            return def;
        }
    }

    private static boolean boolVal(Map<String, Object> m, String k, boolean def) {
        if (m == null) return def;
        Object v = m.get(k);
        if (v instanceof Boolean b) return b;
        return def;
    }

    private static List<Integer> toIntList(Object o) {
        List<Integer> list = new ArrayList<>();
        if (o instanceof List<?> raw) {
            for (Object x : raw) {
                if (x instanceof Number n) list.add(n.intValue());
                else if (x != null) {
                    try {
                        list.add(Integer.parseInt(String.valueOf(x)));
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        return list;
    }

    @Override
    public void afterConnectionClosed(WebSocketSession raw, CloseStatus status) {
        UserSession us = pending.remove(raw.getId());
        if (us == null) return;
        if (us.userId > 0) {
            sessions.remove(us.userId, raw.getId());
            if (us.roomId != null) {
                RoomActor room = roomManager.get(us.roomId);
                if (room != null) room.onUserOffline(us.userId);
            }
        }
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        System.err.println("[ws] transport error: " + exception.getMessage());
    }
}
