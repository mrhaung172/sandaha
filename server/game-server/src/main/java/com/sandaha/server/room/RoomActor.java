package com.sandaha.server.room;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.common.CardPool;
import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.common.MoveValidator;
import com.sandaha.common.Pattern;
import com.sandaha.common.PlayOutcome;
import com.sandaha.common.RuleException;
import com.sandaha.common.SettlementResult;
import com.sandaha.common.TrickHistory;
import com.sandaha.common.TrickPlay;
import com.sandaha.common.paohuzi.PaohuziRound;
import com.sandaha.server.ai.AiPlayer;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.persist.EventData;
import com.sandaha.server.persist.PersistOp;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.persist.RecordData;
import com.sandaha.server.persist.SettleData;
import com.sandaha.server.persist.SnapshotData;
import com.sandaha.server.util.Maps;
import com.sandaha.server.ws.Protocol;
import com.sandaha.server.ws.SessionRegistry;
import org.springframework.scheduling.TaskScheduler;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 单个房间的 Actor：所有状态变更在串行执行器中完成，通过 SessionRegistry 广播、PersistQueue 异步落库。
 */
public class RoomActor {
    private static final SecureRandom SECURE = new SecureRandom();

    public static class Seat {
        public int seat;
        public long userId;
        public String nickname;
        public boolean robot;
        public String aiLevel = "L1";
        public boolean online;
        public int score;      // 房间维度积分（新进入房间为 0，可为负）
        public boolean ready;  // 准备状态（房主视为已准备）
    }

    public final String roomId;
    public final String roomCode;
    public final int baseStake;
    String gameType = "sandaha";
    boolean redBlack = true;

    private String ruleProfileId() {
        if (gameType.equals("paohuzi")) return redBlack ? "paohuzi_red_black" : "paohuzi_plain";
        return "hunan_standard";
    }
    private boolean fillAi = true; // 开局时空位是否由 AI 补齐
    private String aiLevel = "L1";

    private final List<Seat> seats = new ArrayList<>(4);
    private int ownerSeat = 0;
    private long ownerUserId = 0;
    private int roundNo = 0;
    private String status = "WAITING";
    private GameEngine game;
    private int firstBidSeat = 0;
    private int nextFirstBidSeat = -1; // 上一局结算确定的下一局起叫座位（返回等待后仍保留）
    private long deadline = 0;
    private int eventSeq = 0;
    private long createdAt = System.currentTimeMillis();
    private long lastActiveAt = createdAt;
    private long emptyAt = 0;
    private long lastRoundStartedAt = 0;

    private final SessionRegistry sessions;
    private final PersistQueue persist;
    private final ObjectMapper mapper;
    private final AppProperties props;
    private final TaskScheduler scheduler;
    private final RoomManager manager;
    private final SerialExecutor serial;

    private ScheduledFuture<?> turnTimer;
    private ScheduledFuture<?> autoFuture;
    private ScheduledFuture<?> cleanupFuture;
    private final Map<Integer, ScheduledFuture<?>> offlineTimers = new LinkedHashMap<>();
    private int turnToken = 0;
    private volatile boolean disposed = false;

    public RoomActor(String roomId, String roomCode, int baseStake, boolean fillAi,
                     SessionRegistry sessions, PersistQueue persist, ObjectMapper mapper,
                     AppProperties props, TaskScheduler scheduler, RoomManager manager, Executor delegate) {
        this.roomId = roomId;
        this.roomCode = roomCode;
        this.baseStake = baseStake;
        this.fillAi = fillAi;
        this.sessions = sessions;
        this.persist = persist;
        this.mapper = mapper;
        this.props = props;
        this.scheduler = scheduler;
        this.manager = manager;
        this.serial = new SerialExecutor(delegate);
        for (int i = 0; i < 4; i++) seats.add(null);
    }

    public void submit(Runnable r) {
        if (disposed) return;
        serial.execute(r);
    }

    public String getStatus() { return status; }
    public int getRoundNo() { return roundNo; }
    public long getOwnerUserId() { return ownerUserId; }
    public long getLastActiveAt() { return lastActiveAt; }
    public long getEmptyAt() { return emptyAt; }
    public boolean hasHuman() {
        for (Seat s : seats) if (s != null && !s.robot) return true;
        return false;
    }
    public boolean hasOnlineHuman() {
        for (Seat s : seats) if (s != null && !s.robot && s.online) return true;
        return false;
    }
    public boolean hasUser(long userId) {
        for (Seat s : seats) if (s != null && !s.robot && s.userId == userId) return true;
        return false;
    }
    public boolean isFull() {
        for (Seat s : seats) if (s == null) return false;
        return true;
    }
    public boolean isEmpty() {
        for (Seat s : seats) if (s != null) return false;
        return true;
    }

    // ====================== 房间装配 ======================

    public int addSeat(long userId, String nickname, boolean robot, String aiLevel) {
        for (int i = 0; i < 4; i++) {
            if (seats.get(i) == null) {
                Seat s = new Seat();
                s.seat = i;
                s.userId = userId;
                s.nickname = nickname;
                s.robot = robot;
                s.aiLevel = aiLevel == null ? "L1" : aiLevel;
                s.online = !robot;
                s.score = 0;
                if (!robot) emptyAt = 0;
                seats.set(i, s);
                if (i == ownerSeat || seats.get(ownerSeat) == null) {
                    ownerSeat = i;
                    ownerUserId = userId;
                    s.ready = !robot;
                } else {
                    s.ready = robot;
                }
                return i;
            }
        }
        return -1;
    }

    /** 真人加入：优先坐空位，若空位已满但存在 AI 补位座位则顶替该 AI（房间积分重新从 0 开始）。 */
    public int addOrReplaceRobotSeat(long userId, String nickname) {
        if (hasUser(userId)) return seatOfUser(userId);
        int seat = addSeat(userId, nickname, false, null);
        if (seat >= 0) return seat;
        for (int i = 0; i < 4; i++) {
            Seat s = seats.get(i);
            if (s != null && s.robot) {
                s.userId = userId;
                s.nickname = nickname;
                s.robot = false;
                s.aiLevel = null;
                s.online = true;
                s.score = 0;
                s.ready = false;
                emptyAt = 0;
                return i;
            }
        }
        return -1;
    }

    public void setAiLevel(String aiLevel) {
        this.aiLevel = aiLevel == null ? "L1" : aiLevel;
    }

    public boolean isFillAi() { return fillAi; }
    public String getAiLevel() { return aiLevel; }
    public String getOwnerNickname() {
        Seat s = seats.get(ownerSeat);
        return s == null ? "" : s.nickname;
    }
    public int humanCount() {
        int c = 0;
        for (Seat s : seats) if (s != null && !s.robot) c++;
        return c;
    }
    public int joinedCount() {
        int c = 0;
        for (Seat s : seats) if (s != null) c++;
        return c;
    }
    public long getCreatedAt() { return createdAt; }

    /** 房间列表摘要（大厅搜索/加入用） */
    public Map<String, Object> summary() {
        List<Map<String, Object>> seatBrief = new ArrayList<>();
        for (Seat s : seats) {
            if (s == null) continue;
            seatBrief.add(Maps.map("seat", s.seat, "nickname", s.nickname, "robot", s.robot,
                    "online", s.online, "ready", s.ready, "score", s.score));
        }
        return Maps.map(
                "roomId", roomId, "roomCode", roomCode, "baseStake", baseStake,
                "gameType", gameType, "redBlack", redBlack,
                "status", status, "roundNo", roundNo, "ownerSeat", ownerSeat,
                "ownerUserId", ownerUserId, "owner", getOwnerNickname(), "fillAi", fillAi,
                "humans", humanCount(), "total", joinedCount(),
                "seats", seatBrief, "createdAt", createdAt);
    }

    public void restore(RoomSnapshot snap) {
        this.gameType = snap.gameType;
        this.redBlack = snap.redBlack;
        this.ownerSeat = snap.ownerSeat;
        this.ownerUserId = snap.ownerUserId;
        this.roundNo = snap.roundNo;
        this.status = snap.status;
        this.fillAi = snap.fillAi;
        this.game = snap.game;
        this.firstBidSeat = snap.firstBidSeat;
        this.deadline = snap.deadline;
        this.eventSeq = snap.eventSeq;
        this.lastRoundStartedAt = snap.roundStartedAt > 0 ? snap.roundStartedAt : snap.savedAt;
        for (int i = 0; i < 4; i++) seats.set(i, null);
        if (snap.seats != null) {
            for (RoomSnapshot.SeatSnapshot ss : snap.seats) {
                Seat s = new Seat();
                s.seat = ss.seat;
                s.userId = ss.userId;
                s.nickname = ss.nickname;
                s.robot = ss.robot;
                s.aiLevel = ss.aiLevel;
                s.online = false;
                s.score = ss.score;
                s.ready = ss.ready;
                if (ss.seat >= 0 && ss.seat < 4) seats.set(ss.seat, s);
            }
        }
    }

    public RoomSnapshot buildSnapshotObject() {
        RoomSnapshot rs = new RoomSnapshot();
        rs.roomId = roomId;
        rs.roomCode = roomCode;
        rs.ruleProfileId = ruleProfileId();
        rs.gameType = gameType;
        rs.redBlack = redBlack;
        rs.status = status;
        rs.ownerUserId = ownerUserId;
        rs.ownerSeat = ownerSeat;
        rs.baseStake = baseStake;
        rs.fillAi = fillAi;
        rs.roundNo = roundNo;
        rs.firstBidSeat = firstBidSeat;
        rs.deadline = deadline;
        rs.eventSeq = eventSeq;
        rs.roundStartedAt = lastRoundStartedAt;
        rs.game = game;
        rs.savedAt = System.currentTimeMillis();
        for (Seat s : seats) {
            if (s == null) continue;
            RoomSnapshot.SeatSnapshot ss = new RoomSnapshot.SeatSnapshot();
            ss.seat = s.seat;
            ss.userId = s.userId;
            ss.nickname = s.nickname;
            ss.robot = s.robot;
            ss.aiLevel = s.aiLevel;
            ss.score = s.score;
            ss.ready = s.ready;
            rs.seats.add(ss);
        }
        return rs;
    }

    private SnapshotData buildSnapshotData() {
        SnapshotData sd = new SnapshotData();
        sd.roomId = roomId;
        sd.roomCode = roomCode;
        sd.gameId = game != null && game.gameId != null ? game.gameId : "";
        sd.roundNo = roundNo;
        sd.status = status;
        sd.eventSeq = eventSeq;
        try {
            sd.stateJson = mapper.writeValueAsString(buildSnapshotObject());
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        return sd;
    }

    // ====================== 广播/发送 ======================

    private void sendToSeat(int seatIdx, int cmd, Map<String, Object> data) {
        Seat s = seats.get(seatIdx);
        if (s == null || s.robot) return;
        sessions.send(s.userId, cmd, roomId, data);
    }

    private void broadcast(int cmd, Map<String, Object> data) {
        for (int i = 0; i < 4; i++) sendToSeat(i, cmd, data);
    }

    private void sendAck(long userId, int reqSeq) {
        if (reqSeq < 0) return;
        sessions.send(userId, Protocol.ACK, roomId, Maps.map("reqSeq", reqSeq, "ok", true));
    }

    private void sendError(long userId, int reqSeq, int code, String msg) {
        if (userId <= 0) return;
        sessions.sendError(userId, roomId, reqSeq, code, msg);
    }

    private List<Map<String, Object>> seatsList() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (Seat s : seats) {
            if (s == null) continue;
            list.add(Maps.map("seat", s.seat, "userId", s.userId, "nickname", s.nickname,
                    "robot", s.robot, "aiLevel", s.aiLevel, "online", s.online,
                    "score", s.score, "ready", s.ready || s.seat == ownerSeat,
                    "isOwner", s.seat == ownerSeat));
        }
        return list;
    }

    private List<Integer> handCounts() {
        List<Integer> l = new ArrayList<>(4);
        for (int i = 0; i < 4; i++) l.add(game == null || game.hands.size() <= i ? 0 : game.hands.get(i).size());
        return l;
    }

    private int[] onlineArray() {
        int[] a = new int[4];
        for (int i = 0; i < 4; i++) a[i] = seats.get(i) != null && seats.get(i).online ? 1 : 0;
        return a;
    }

    private Map<String, Object> roomStateBase(int yourSeat) {
        Map<String, Object> m = Maps.map(
                "roomId", roomId, "roomCode", roomCode, "baseStake", baseStake,
                "ruleProfileId", ruleProfileId(), "gameType", gameType, "redBlack", redBlack,
                "ownerSeat", ownerSeat, "ownerUserId", ownerUserId,
                "fillAi", fillAi, "roundNo", roundNo, "status", status, "yourSeat", yourSeat, "seats", seatsList());
        return m;
    }

    private void sendRoomStateToAll() {
        for (Seat s : seats) {
            if (s == null || s.robot) continue;
            sessions.send(s.userId, Protocol.ROOM_STATE, roomId, roomStateBase(s.seat));
        }
    }

    private void sendRoomState(int seatIdx) {
        Seat s = seats.get(seatIdx);
        if (s == null || s.robot) return;
        sessions.send(s.userId, Protocol.ROOM_STATE, roomId, roomStateBase(seatIdx));
    }

    private void sendGameSnapshot(int seatIdx) {
        Seat s = seats.get(seatIdx);
        if (s == null || s.robot) return;
        Map<String, Object> m = roomStateBase(seatIdx);
        if (game == null) {
            sessions.send(s.userId, Protocol.GAME_SNAPSHOT, roomId, m);
            return;
        }
        m.put("phase", game.phase.name());
        m.put("gameId", game.gameId);
        m.put("dealerSeat", game.dealerSeat);
        m.put("hand", new ArrayList<>(game.hands.get(seatIdx)));
        m.put("handCounts", handCounts());
        m.put("turnSeat", game.turnSeat);
        m.put("deadline", deadline);
        m.put("trustee", game.trustee);
        m.put("online", onlineArray());
        if (game.settlement != null) {
            m.put("settlement", game.settlement);
            m.put("nextFirstBidSeat", game.settlement.nextFirstBidSeat);
        }
        if (game.paohuzi != null) {
            m.put("paohuzi", game.paohuzi.view(seatIdx));
            sessions.send(s.userId, Protocol.GAME_SNAPSHOT, roomId, m);
            return;
        }
        m.put("bidScore", game.bidScore);
        m.put("firstBidSeat", game.firstBidSeat);
        m.put("currentLowest", game.currentLowest);
        m.put("currentBidder", game.currentBidder);
        if (game.phase == GamePhase.BIDDING && game.currentBidder == seatIdx) {
            m.put("forced", game.isForcedBid(seatIdx));
        }
        m.put("bidActions", game.bidActions);
        putIfNotNull(m, "trump", game.trump);
        // 收底后是庄家拿到的底牌，扣底后是庄家实际扣下的 8 张。只发给庄家本人。
        if (seatIdx == game.dealerSeat) {
            m.put("bottom", new ArrayList<>(game.bottom));
        }
        List<Map<String, Object>> trick = new ArrayList<>();
        for (TrickPlay tp : game.currentTrick) {
            Map<String, Object> tm = Maps.map("seat", tp.seat, "cardIds", new ArrayList<>(tp.cardIds), "kind", tp.kind);
            putIfNotNull(tm, "pattern", patternSummary(tp.pattern));
            trick.add(tm);
        }
        m.put("currentTrick", trick);
        m.put("trickNo", game.trickNo);
        m.put("xianTrickPoints", game.xianTrickPoints);
        m.put("zhuangTrickPoints", game.zhuangTrickPoints);
        m.put("firstPlayDone", game.firstPlayDone);
        List<Map<String, Object>> hist = new ArrayList<>();
        for (TrickHistory h : game.history) {
            hist.add(Maps.map("trickNo", h.trickNo, "winnerSeat", h.winnerSeat, "points", h.points,
                    "plays", playsList(h)));
        }
        m.put("history", hist);
        if (game.phase == GamePhase.PLAYING && game.turnSeat == seatIdx) {
            MoveValidator.FollowHint hint = computeHint(seatIdx);
            TrickPlay leadNow = game.currentTrick.isEmpty() ? null : game.currentTrick.get(0);
            m.put("selectable", hint.selectable());
            m.put("mandatory", hint.mandatory());
            m.put("leadGroup", leadNow != null && leadNow.pattern != null ? leadNow.pattern.group : -1);
            m.put("mustPlayCount", leadNow != null ? leadNow.cardIds.size() : 0);
        }
        m.put("surrender", game.surrender);
        sessions.send(s.userId, Protocol.GAME_SNAPSHOT, roomId, m);
    }

    private static void putIfNotNull(Map<String, Object> m, String k, Object v) {
        if (v != null) m.put(k, v);
    }

    private int seatOfUser(long userId) {
        for (int i = 0; i < 4; i++) {
            Seat s = seats.get(i);
            if (s != null && !s.robot && s.userId == userId) return i;
        }
        return -1;
    }

    // ====================== 玩家在线/离线 ======================

    public void onUserOnline(long userId) {
        submit(() -> doUserOnline(userId));
    }

    private void doUserOnline(long userId) {
        int idx = seatOfUser(userId);
        if (idx < 0) return;
        Seat s = seats.get(idx);
        s.online = true;
        lastActiveAt = System.currentTimeMillis();
        ScheduledFuture<?> of = offlineTimers.remove(idx);
        if (of != null) of.cancel(false);
        boolean active = game != null && !"FINISHED".equals(status) && game.phase != GamePhase.FINISHED;
        if (active) {
            // 重启后首位真人回桌才恢复计时，其余未回桌的真人按离线规则处理。
            if (cleanupFuture != null) {
                cleanupFuture.cancel(false);
                cleanupFuture = null;
                for (Seat other : seats) {
                    if (!other.robot && !other.online && game.trustee[other.seat] == 0) scheduleOfflineTrustee(other.seat);
                }
            }
            long now = System.currentTimeMillis();
            if (game.lastActionAt != null && idx < game.lastActionAt.length) {
                game.lastActionAt[idx] = now;
            }
            if (game.trustee[idx] == 1) {
                game.applyTrustee(idx, false);
                broadcast(Protocol.TRUSTEE_STATE, Maps.map("seat", idx, "auto", false));
                recordEvent("TRUSTEE", Maps.map("seat", idx, "auto", false), false);
            }
            // 回到对局时若轮到该玩家，重置完整回合计时，避免离线/恢复后的旧 deadline 立即触发自动操作
            if (game.actorSeat() == idx) resetDeadlineForActor();
            scheduleTurn();
        }
        sendRoomStateToAll();
        sendGameSnapshot(idx);
    }

    public void onUserOffline(long userId) {
        submit(() -> doUserOffline(userId));
    }

    private void doUserOffline(long userId) {
        int idx = seatOfUser(userId);
        if (idx < 0) return;
        Seat s = seats.get(idx);
        s.online = false;
        lastActiveAt = System.currentTimeMillis();
        sendRoomStateToAll();
        if (game == null || !"PLAYING".equals(status)) return;
        scheduleOfflineTrustee(idx);
        // 离线玩家当前回合不进行 20s 超时代打，等待其回来；离线满 2 分钟由离线托管接手
        if (game.actorSeat() == idx) scheduleTurn();
    }

    // ====================== 开始新一局 ======================

    public void startIfReady(long reqUserId, int reqSeq, boolean autoStart) {
        submit(() -> {
            try {
                if ("PLAYING".equals(status) && game != null && game.phase != GamePhase.FINISHED) {
                    if (reqUserId > 0) sendError(reqUserId, reqSeq, 20005, "对局进行中");
                    return;
                }
                if (!autoStart && reqUserId > 0 && reqUserId != ownerUserId) {
                    sendError(reqUserId, reqSeq, 20004, "只有房主可以开始游戏");
                    return;
                }
                if (!autoStart) {
                    if (!isFull()) {
                        if (fillAi) {
                            fillEmptyWithAi();
                        } else {
                            if (reqUserId > 0) sendError(reqUserId, reqSeq, 20005, "等待其他玩家入座");
                            return;
                        }
                    }
                    for (Seat st : seats) {
                        if (st == null || st.robot) continue;
                        if (st.seat == ownerSeat) continue;
                        if (!st.ready) {
                            if (reqUserId > 0) sendError(reqUserId, reqSeq, 20005, "还有玩家未准备");
                            return;
                        }
                    }
                }
                if (!isFull()) {
                    if (reqUserId > 0) sendError(reqUserId, reqSeq, 20005, "等待玩家入座");
                    return;
                }
                doStartNextRound(reqUserId, reqSeq);
            } catch (RuleException e) {
                sendError(reqUserId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(reqUserId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void fillEmptyWithAi() {
        String[] names = {"AI·湘妹", "AI·老倌", "AI·满哥"};
        int aiIdx = 0;
        for (int i = 0; i < 4; i++) {
            if (seats.get(i) != null) continue;
            Seat s = new Seat();
            s.seat = i;
            s.userId = 0L;
            String base = names[aiIdx++ % names.length];
            String name = base;
            for (Seat ex : seats) {
                if (ex != null && name.equals(ex.nickname)) name = base + "·" + (i + 1);
            }
            s.nickname = name;
            s.robot = true;
            s.aiLevel = aiLevel;
            s.online = true;
            s.ready = true;
            s.score = 0;
            seats.set(i, s);
        }
    }

    private void doStartNextRound(long reqUserId, int reqSeq) {
        roundNo++;
        int fbs;
        if (nextFirstBidSeat >= 0) fbs = nextFirstBidSeat;
        else if (game != null && game.settlement != null) fbs = game.settlement.nextFirstBidSeat;
        else fbs = ThreadLocalRandom.current().nextInt(4);
        String gid = "G" + Long.toString(System.currentTimeMillis(), 36)
                + Integer.toString(ThreadLocalRandom.current().nextInt(1296), 36) + "R" + roundNo;
        long seed = SECURE.nextLong();
        GameEngine ng = new GameEngine();
        PaohuziRound phz = null;
        if (gameType.equals("paohuzi")) {
            phz = new PaohuziRound();
            phz.redBlack = redBlack;
        }
        ng.startNewRound(gid, roundNo, fbs, seed, baseStake, phz);
        this.game = ng;
        this.status = "PLAYING";
        this.eventSeq = 0;
        this.firstBidSeat = fbs;
        this.lastRoundStartedAt = System.currentTimeMillis();
        this.lastActiveAt = System.currentTimeMillis();
        this.deadline = System.currentTimeMillis() + phaseSec() * 1000L;

        recordCritical("DEAL", Maps.map("seed", seed, "firstBidSeat", fbs, "roundNo", roundNo,
                "gameType", gameType, "redBlack", redBlack), false);

        sendRoomStateToAll();
        if (phz != null) {
            for (Seat st : seats) {
                if (!st.robot && !st.online) scheduleOfflineTrustee(st.seat);
                sendGameSnapshot(st.seat);
            }
            if (reqUserId > 0) sendAck(reqUserId, reqSeq);
            scheduleTurn();
            return;
        }
        broadcast(Protocol.GAME_START, Maps.map("roundNo", roundNo, "firstBidSeat", fbs,
                "baseStake", baseStake, "roomCode", roomCode, "gameId", gid, "seats", seatsList()));
        for (int s = 0; s < 4; s++) {
            Seat st = seats.get(s);
            if (st != null && !st.robot) {
                if (!st.online) scheduleOfflineTrustee(s);
                sendToSeat(s, Protocol.DEAL, Maps.map("seat", s, "hand", new ArrayList<>(game.hands.get(s)),
                        "handCounts", handCounts(), "firstBidSeat", fbs, "deadline", deadline, "roundNo", roundNo));
            }
        }
        broadcast(Protocol.BID_TURN, Maps.map("seat", game.currentBidder, "currentLowest", 0,
                "minNext", 80, "deadline", deadline, "forced", game.isForcedBid(game.currentBidder)));
        if (reqUserId > 0) sendAck(reqUserId, reqSeq);
        scheduleTurn();
    }

    public void handleStartGame(long userId, int reqSeq) {
        startIfReady(userId, reqSeq, false);
    }

    // ====================== 事件持久化辅助 ======================

    private String toJson(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            return "{}";
        }
    }

    private void recordEvent(String type, Map<String, Object> payload, boolean auto) {
        if (game == null || game.gameId == null) return;
        eventSeq++;
        EventData e = new EventData(game.gameId, eventSeq, roomId, type, toJson(payload), auto);
        persist.addEvent(e);
    }

    private void recordCritical(String type, Map<String, Object> payload, boolean auto) {
        if (game == null || game.gameId == null) return;
        eventSeq++;
        EventData e = new EventData(game.gameId, eventSeq, roomId, type, toJson(payload), auto);
        SnapshotData s = buildSnapshotData();
        PersistOp op = persist.addCritical(e, s);
        persist.await(op, 1500);
    }

    // ====================== 叫分 ======================

    public void handleBid(long userId, int score, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                doBid(seat, score, false, userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void doBid(int seat, int score, boolean auto, Long reqUserId, int reqSeq) {
        if (game == null) throw new RuleException(20005, "对局尚未开始");
        game.bid(seat, score);
        if (!auto && game.lastActionAt != null) game.lastActionAt[seat] = System.currentTimeMillis();
        lastActiveAt = System.currentTimeMillis();
        if (game.phase == GamePhase.DECLARE_TRUMP) {
            deadline = System.currentTimeMillis() + props.getTimers().getDeclareSec() * 1000L;
            boolean allPass = true;
            for (int s = 0; s < 4; s++) if (!game.passed[s]) allPass = false;
            recordCritical("DEALER_DECIDED", Maps.map("seat", seat, "score", score, "auto", auto,
                    "dealerSeat", game.dealerSeat, "bidScore", game.bidScore, "allPass", allPass,
                    "deadline", deadline), auto);
            broadcast(Protocol.BID_RESULT, Maps.map("seat", seat, "score", score, "auto", auto, "currentLowest", game.currentLowest));
            broadcast(Protocol.DEALER_DECIDED, Maps.map("dealerSeat", game.dealerSeat, "bidScore", game.bidScore,
                    "allPass", allPass, "deadline", deadline));
            for (int s = 0; s < 4; s++) {
                Seat st = seats.get(s);
                if (st == null || st.robot) continue;
                Map<String, Object> d = Maps.map("seat", seat, "dealerSeat", game.dealerSeat, "handCounts", handCounts(),
                        "count", 8, "deadline", deadline);
                if (s == game.dealerSeat) {
                    d.put("hand", new ArrayList<>(game.hands.get(s)));
                    d.put("bottom", new ArrayList<>(game.bottom));
                }
                sendToSeat(s, Protocol.BOTTOM_TAKEN, d);
            }
        } else {
            deadline = System.currentTimeMillis() + props.getTimers().getBidSec() * 1000L;
            recordEvent("BID", Maps.map("seat", seat, "score", score, "auto", auto, "currentLowest", game.currentLowest), auto);
            broadcast(Protocol.BID_RESULT, Maps.map("seat", seat, "score", score, "auto", auto, "currentLowest", game.currentLowest));
            int next = game.currentBidder;
            int minNext = game.currentLowest == 0 ? 80 : Math.max(5, game.currentLowest - 5);
            broadcast(Protocol.BID_TURN, Maps.map("seat", next, "currentLowest", game.currentLowest,
                    "minNext", minNext, "deadline", deadline, "forced", game.isForcedBid(next)));
        }
        if (reqUserId != null && reqSeq >= 0) sendAck(reqUserId, reqSeq);
        scheduleTurn();
    }

    // ====================== 定主 / 扣底 ======================

    public void handleDeclare(long userId, String trump, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                doDeclare(seat, trump, false, userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void doDeclare(int seat, String trump, boolean auto, Long reqUserId, int reqSeq) {
        if (game == null) throw new RuleException(20005, "对局尚未开始");
        game.declareTrump(seat, trump);
        if (!auto && game.lastActionAt != null) game.lastActionAt[seat] = System.currentTimeMillis();
        deadline = System.currentTimeMillis() + props.getTimers().getBurySec() * 1000L;
        recordCritical("TRUMP_DECLARED", Maps.map("seat", seat, "trump", game.trump, "auto", auto), auto);
        broadcast(Protocol.TRUMP_DECLARED, Maps.map("seat", seat, "trump", game.trump, "auto", auto, "deadline", deadline));
        if (reqUserId != null && reqSeq >= 0) sendAck(reqUserId, reqSeq);
        scheduleTurn();
    }

    @SuppressWarnings("unchecked")
    public void handleBury(long userId, List<Integer> cardIds, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                doBury(seat, cardIds, false, userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void doBury(int seat, List<Integer> cardIds, boolean auto, Long reqUserId, int reqSeq) {
        if (game == null) throw new RuleException(20005, "对局尚未开始");
        game.bury(seat, cardIds);
        if (!auto && game.lastActionAt != null) game.lastActionAt[seat] = System.currentTimeMillis();
        deadline = System.currentTimeMillis() + props.getTimers().getPlaySec() * 1000L;
        recordCritical("BURY", Maps.map("seat", seat, "cardIds", new ArrayList<>(cardIds), "auto", auto,
                "handCounts", handCounts()), auto);
        for (int s = 0; s < 4; s++) {
            Seat st = seats.get(s);
            if (st == null || st.robot) continue;
            Map<String, Object> d = Maps.map("seat", seat, "handCounts", handCounts(), "deadline", deadline, "auto", auto);
            if (s == game.dealerSeat) d.put("hand", new ArrayList<>(game.hands.get(s)));
            sendToSeat(s, Protocol.BOTTOM_BURIED, d);
        }
        broadcast(Protocol.PLAY_TURN, Maps.map("seat", game.turnSeat, "trickNo", game.trickNo,
                "leadSeat", game.leaderSeat, "mustPlayCount", 0, "deadline", deadline, "isFirstPlay", true, "newTrick", true));
        sendLegalHint(game.turnSeat);
        if (reqUserId != null && reqSeq >= 0) sendAck(reqUserId, reqSeq);
        scheduleTurn();
    }

    public void handlePaohuzi(long userId, String gameId, int step, int choice, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0 || game == null || game.paohuzi == null || !game.gameId.equals(gameId)) {
                sendError(userId, reqSeq, 20005, "当前不是这局跑胡子");
                return;
            }
            try {
                doPaohuzi(seat, step, choice, false);
                sendAck(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            }
        });
    }

    private void doPaohuzi(int seat, int step, int choice, boolean auto) {
        game.paohuzi.act(game, seat, step, choice);
        lastActiveAt = System.currentTimeMillis();
        if (!auto) game.lastActionAt[seat] = lastActiveAt;
        recordEvent("PAOHUZI_ACTION", Maps.map("seat", seat, "step", step, "choice", choice), auto);
        if (game.phase == GamePhase.FINISHED) finalizeGame();
        else deadline = lastActiveAt + phaseSec() * 1000L;
        for (Seat st : seats) sendGameSnapshot(st.seat);
        scheduleTurn();
    }

    // ====================== 三打哈出牌 ======================

    public void handlePlay(long userId, List<Integer> cardIds, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                doPlay(seat, cardIds, false, userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void doPlay(int seat, List<Integer> cardIds, boolean auto, Long reqUserId, int reqSeq) {
        if (game == null) throw new RuleException(20005, "对局尚未开始");
        PlayOutcome out = game.play(seat, cardIds);
        if (!auto && game.lastActionAt != null) game.lastActionAt[seat] = System.currentTimeMillis();
        lastActiveAt = System.currentTimeMillis();
        Map<String, Object> cardEv = Maps.map(
                "seat", seat, "cardIds", new ArrayList<>(out.actualCards),
                "kind", out.kind, "kindLabel", kindLabel(out.kind),
                "downgraded", out.downgraded, "auto", auto,
                "handCounts", handCounts(), "trickNo", out.trickCompleted ? out.completedTrick.trickNo : game.trickNo);
        putIfNotNull(cardEv, "pattern", patternSummary(out.pattern));
        recordEvent("PLAY", cardEv, auto);
        broadcast(Protocol.CARD_PLAYED, cardEv);
        if (reqUserId != null && reqSeq >= 0) sendAck(reqUserId, reqSeq);

        if (!out.trickCompleted) {
            deadline = System.currentTimeMillis() + props.getTimers().getPlaySec() * 1000L;
            TrickPlay lead = game.currentTrick.get(0);
            int leadGroup = lead.pattern != null ? lead.pattern.group : -1;
            broadcast(Protocol.PLAY_TURN, Maps.map("seat", game.turnSeat, "trickNo", game.trickNo,
                    "leadSeat", game.leaderSeat, "leadGroup", leadGroup,
                    "mustPlayCount", lead.cardIds.size(), "deadline", deadline, "isFirstPlay", false, "newTrick", false));
            sendLegalHint(game.turnSeat);
            scheduleTurn();
            return;
        }
        // 本轮结束
        TrickHistory th = out.completedTrick;
        Map<String, Object> tr = Maps.map("trickNo", th.trickNo, "winnerSeat", th.winnerSeat, "plays", playsList(th),
                "trickPoints", th.points, "xianTrickPoints", game.xianTrickPoints, "zhuangTrickPoints", game.zhuangTrickPoints,
                "handCounts", handCounts(), "nextLeaderSeat", out.gameFinished ? -1 : th.winnerSeat,
                "nextDeadline", out.gameFinished ? 0L : System.currentTimeMillis() + props.getTimers().getPlaySec() * 1000L,
                "gameFinished", out.gameFinished);
        if (out.gameFinished) {
            deadline = 0;
            recordEvent("TRICK_RESULT", tr, auto);
            broadcast(Protocol.TRICK_RESULT, tr);
            finalizeGame();
        } else {
            deadline = System.currentTimeMillis() + props.getTimers().getPlaySec() * 1000L;
            tr.put("nextDeadline", deadline);
            recordCritical("TRICK_RESULT", tr, auto);
            broadcast(Protocol.TRICK_RESULT, tr);
            broadcast(Protocol.PLAY_TURN, Maps.map("seat", game.turnSeat, "trickNo", game.trickNo,
                    "leadSeat", game.leaderSeat, "mustPlayCount", 0, "deadline", deadline, "isFirstPlay", true, "newTrick", true));
            sendLegalHint(game.turnSeat);
            scheduleTurn();
        }
    }

    // ====================== 结算 / 投降 ======================

    public void handleSurrender(long userId, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                if (game == null) throw new RuleException(20005, "对局尚未开始");
                game.surrender(seat);
                broadcast(Protocol.SURRENDER_ACCEPTED, Maps.map("seat", seat));
                sendAck(userId, reqSeq);
                finalizeGame();
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void finalizeGame() {
        cancelTimers();
        status = "FINISHED";
        deadline = 0;
        SettlementResult r = game.settlement;
        if (r == null) return;
        nextFirstBidSeat = r.nextFirstBidSeat;
        // 房间维度积分：每局结算累加到各座位本房积分（可为负），不绑定个人账号
        for (int s = 0; s < 4; s++) {
            Seat st = seats.get(s);
            if (st != null && r.perSeatDelta != null && s < r.perSeatDelta.length) {
                st.score += r.perSeatDelta[s];
            }
        }
        if (r.undercutMult > 0 && r.bottomCards != null) {
            broadcast(Protocol.UNDERCUT_REVEAL, Maps.map("bottom", new ArrayList<>(r.bottomCards),
                    "multiplier", r.undercutMult, "bottomPoints", r.bottomPoints, "xianScore", r.xianScore));
        }
        eventSeq++;
        EventData ev = new EventData(game.gameId, eventSeq, roomId, "SETTLE", toJson(Maps.map("settlement", r)), false);
        SnapshotData snap = buildSnapshotData();
        SettleData sd = buildSettleData();
        PersistOp op = persist.addSettle(ev, snap, sd);
        persist.await(op, 2000);

        List<Map<String, Object>> seatOut = new ArrayList<>();
        for (int s = 0; s < 4; s++) {
            Seat st = seats.get(s);
            if (st == null) continue;
            seatOut.add(Maps.map("seat", s, "userId", st.userId, "nickname", st.nickname,
                    "robot", st.robot, "coinDelta", r.perSeatDelta[s], "score", st.score,
                    "online", st.online, "ready", st.ready || s == ownerSeat, "isOwner", s == ownerSeat));
        }
        broadcast(Protocol.GAME_OVER, Maps.map("gameId", game.gameId, "roundNo", roundNo,
                "settlement", r, "nextFirstBidSeat", r.nextFirstBidSeat, "baseStake", baseStake,
                "roomCode", roomCode, "seats", seatOut));
        sendRoomStateToAll();
        lastActiveAt = System.currentTimeMillis();
    }

    private SettleData buildSettleData() {
        SettlementResult r = game.settlement;
        SettleData sd = new SettleData();
        sd.ruleProfileId = ruleProfileId();
        sd.gameId = game.gameId;
        sd.roomId = roomId;
        sd.roomCode = roomCode;
        sd.roundNo = roundNo;
        sd.baseStake = baseStake;
        Seat owner = seats.get(ownerSeat);
        sd.ownerUserId = owner == null ? 0 : owner.userId;
        sd.xianWin = r.xianWin;
        for (int s = 0; s < 4; s++) {
            Seat st = seats.get(s);
            if (st == null) continue;
            RecordData rd = new RecordData();
            rd.seat = s;
            rd.userId = st.robot ? 0 : st.userId;
            rd.nickname = st.nickname;
            rd.isDealer = s == game.dealerSeat;
            rd.isSurrender = r.surrender;
            rd.bidScore = r.bidScore;
            rd.trump = game.trump;
            rd.xianScore = r.xianScore;
            rd.undercutMult = r.undercutMult;
            rd.bottomPoints = r.bottomPoints;
            rd.grade = r.grade;
            rd.coinDelta = r.perSeatDelta[s];
            rd.scoreAfter = st.score;
            rd.durationMs = (int) Math.max(0, System.currentTimeMillis() - lastRoundStartedAt);
            sd.records.add(rd);
        }
        return sd;
    }

    // ====================== 托管 ======================

    public void handleTrustee(long userId, boolean auto, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            try {
                if (game == null || "FINISHED".equals(status)) throw new RuleException(20005, "当前没有进行中的对局");
                game.applyTrustee(seat, auto);
                if (!auto && game.lastActionAt != null) game.lastActionAt[seat] = System.currentTimeMillis();
                broadcast(Protocol.TRUSTEE_STATE, Maps.map("seat", seat, "auto", auto));
                recordEvent("TRUSTEE", Maps.map("seat", seat, "auto", auto), auto);
                sendAck(userId, reqSeq);
                // 无论开启还是取消托管，只要当前轮到该玩家就重新调度（取消未执行的 AI 定时任务 / 重新计时）
                if (game.actorSeat() == seat) {
                    if (!auto) resetDeadlineForActor();
                    scheduleTurn();
                }
                if (game.phase == GamePhase.PLAYING && game.turnSeat == seat) sendLegalHint(seat);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    // ====================== 快照 / 离开 ======================

    public void handleGetSnapshot(long userId, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            sendRoomState(seat);
            sendGameSnapshot(seat);
            sendAck(userId, reqSeq);
        });
    }

    /** 暂离：解绑连接但保留房间/对局，离线满 2 分钟才自动托管，玩家可随时回来继续。 */
    public void handleDetach(long userId) {
        submit(() -> {
            int idx = seatOfUser(userId);
            if (idx < 0) return;
            Seat s = seats.get(idx);
            s.online = false;
            lastActiveAt = System.currentTimeMillis();
            sendRoomStateToAll();
            if (game == null || !"PLAYING".equals(status)) return;
            scheduleOfflineTrustee(idx);
            if (game.actorSeat() == idx) scheduleTurn();
        });
    }

    private void scheduleOfflineTrustee(int idx) {
        ScheduledFuture<?> old = offlineTimers.remove(idx);
        if (old != null) old.cancel(false);
        ScheduledFuture<?> f = scheduler.schedule(() -> submit(() -> {
            Seat cur = seats.get(idx);
            if (cur == null || cur.online || game == null || !"PLAYING".equals(status)) return;
            if (game.trustee[idx] == 1) return;
            // 2 分钟无主动操作/离线满 2 分钟才进入托管
            game.applyTrustee(idx, true);
            broadcast(Protocol.TRUSTEE_STATE, Maps.map("seat", idx, "auto", true));
            recordEvent("TRUSTEE", Maps.map("seat", idx, "auto", true), true);
            if (game.actorSeat() == idx) scheduleTurn();
        }), Instant.now().plusSeconds(120));
        offlineTimers.put(idx, f);
    }

    // ====================== 房间管理（准备/踢人/解散） ======================

    public void handleReady(long userId, boolean ready, int reqSeq) {
        submit(() -> {
            try {
                int seat = seatOfUser(userId);
                if (seat < 0) throw new RuleException(20004, "你不在该房间中");
                if (!"WAITING".equals(status)) throw new RuleException(20005, "当前不在等待开局阶段");
                if (seat == ownerSeat) throw new RuleException(20005, "房主无需准备");
                Seat s = seats.get(seat);
                s.ready = ready;
                lastActiveAt = System.currentTimeMillis();
                broadcast(Protocol.PLAYER_READY, Maps.map("seat", seat, "ready", ready));
                sendRoomStateToAll();
                sendAck(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    public void handleKick(long userId, int targetSeat, int reqSeq) {
        submit(() -> {
            try {
                int seat = seatOfUser(userId);
                if (seat < 0) throw new RuleException(20004, "你不在该房间中");
                if (seat != ownerSeat) throw new RuleException(20004, "只有房主可以移出玩家");
                if (!"WAITING".equals(status)) throw new RuleException(20005, "对局进行中不能移出玩家");
                if (targetSeat < 0 || targetSeat >= 4) throw new RuleException(20002, "座位不存在");
                Seat target = seats.get(targetSeat);
                if (target == null || target.robot) throw new RuleException(20002, "座位不存在");
                if (targetSeat == seat) throw new RuleException(20002, "不能移出自己");
                long targetUid = target.userId;
                String targetName = target.nickname;
                seats.set(targetSeat, null);
                lastActiveAt = System.currentTimeMillis();
                sessions.notifyAndUnbind(targetUid, roomId, Protocol.ROOM_KICKED,
                        Maps.map("roomId", roomId, "roomCode", roomCode, "reason", "你已被房主移出房间"));
                broadcast(Protocol.PLAYER_LEFT, Maps.map("seat", targetSeat, "nickname", targetName, "reason", "kick"));
                sendRoomStateToAll();
                sendAck(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    public void handleDissolve(long userId, int reqSeq) {
        submit(() -> {
            try {
                int seat = seatOfUser(userId);
                if (seat < 0) throw new RuleException(20004, "你不在该房间中");
                if (seat != ownerSeat) throw new RuleException(20004, "只有房主可以解散房间");
                if ("PLAYING".equals(status)) throw new RuleException(20005, "对局进行中，请先结束或离开对局");
                doDeleteRoom(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    /** 从大厅按房间号删除等待/结束中的房间（房间管理：任意玩家可清理，进行中对局不可删） */
    public void handleDeleteRoom(long userId, int reqSeq) {
        submit(() -> {
            try {
                if ("PLAYING".equals(status) && game != null && game.phase != GamePhase.FINISHED) {
                    throw new RuleException(20005, "对局进行中，不能删除房间");
                }
                doDeleteRoom(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    private void doDeleteRoom(long userId, int reqSeq) {
        cancelTimers();
        status = "ABORTED";
        if (reqSeq >= 0) {
            sessions.send(userId, Protocol.ACK, "", Maps.map("reqSeq", reqSeq, "ok", true));
        }
        sessions.notifyRoomAndUnbind(roomId, Protocol.ROOM_DISSOLVED,
                Maps.map("roomId", roomId, "roomCode", roomCode, "reason", "房主已删除房间"));
        manager.removeRoom(roomId);
    }

    /** 重置房间内所有座位积分为 0（房主，对局结束后或等待开局时可用） */
    public void handleResetScores(long userId, int reqSeq) {
        submit(() -> {
            try {
                int seat = seatOfUser(userId);
                if (seat < 0) throw new RuleException(20004, "你不在该房间中");
                if (seat != ownerSeat) throw new RuleException(20004, "只有房主可以重置积分");
                if ("PLAYING".equals(status) && game != null && game.phase != GamePhase.FINISHED) {
                    throw new RuleException(20005, "对局进行中不能重置积分");
                }
                for (Seat s : seats) {
                    if (s != null) s.score = 0;
                }
                lastActiveAt = System.currentTimeMillis();
                if (game != null && "FINISHED".equals(status)) {
                    eventSeq++;
                    EventData ev = new EventData(game.gameId, eventSeq, roomId, "SCORE_RESET",
                            toJson(Maps.map("seats", seatsList())), false);
                    PersistOp op = persist.addCritical(ev, buildSnapshotData());
                    persist.await(op, 1500);
                }
                broadcast(Protocol.SCORE_RESET, Maps.map("seats", seatsList()));
                sendRoomStateToAll();
                sendAck(userId, reqSeq);
            } catch (RuleException e) {
                sendError(userId, reqSeq, e.getCode(), e.getMessage());
            } catch (Exception e) {
                e.printStackTrace();
                sendError(userId, reqSeq, 50000, "服务器内部错误");
            }
        });
    }

    public void handleLeave(long userId, int reqSeq) {
        submit(() -> {
            int seat = seatOfUser(userId);
            if (seat < 0) { sendError(userId, reqSeq, 20004, "你不在该房间中"); return; }
            if ("WAITING".equals(status) || "FINISHED".equals(status)) {
                boolean wasFinished = "FINISHED".equals(status);
                seats.set(seat, null);
                ScheduledFuture<?> off = offlineTimers.remove(seat);
                if (off != null) off.cancel(false);
                lastActiveAt = System.currentTimeMillis();
                if (seat == ownerSeat) {
                    int newOwner = -1;
                    for (Seat st : seats) {
                        if (st != null && !st.robot) { newOwner = st.seat; break; }
                    }
                    if (newOwner >= 0) {
                        ownerSeat = newOwner;
                        Seat ns = seats.get(newOwner);
                        if (ns != null) {
                            ownerUserId = ns.userId;
                            ns.ready = true;
                        }
                    }
                }
                if (wasFinished && hasHuman()) {
                    // 单局结束后有人退出/离开房间：空出座位并回到等待开局状态，其他玩家可加入
                    status = "WAITING";
                    game = null;
                    deadline = 0;
                    for (Seat st : seats) {
                        if (st == null) continue;
                        if (st.robot) { st.ready = true; continue; }
                        st.ready = st.seat == ownerSeat;
                    }
                }
                sendRoomStateToAll();
                if (!hasHuman()) {
                    emptyAt = System.currentTimeMillis();
                }
                return;
            }
            // 对局中退出：会话已解绑；若房间没有其他真人，直接中止旧房间，避免后台 AI 继续代打/产生残留事件
            Seat s = seats.get(seat);
            s.online = false;
            boolean otherHuman = false;
            for (Seat st : seats) {
                if (st != null && !st.robot && st.seat != seat) otherHuman = true;
            }
            if (!otherHuman) {
                status = "ABORTED";
                cancelTimers();
                seats.set(seat, null);
                emptyAt = System.currentTimeMillis();
                try {
                    SnapshotData snap = buildSnapshotData();
                    snap.status = "ABORTED";
                    persist.await(persist.addSettle(null, snap, null), 1000);
                } catch (Exception ignored) {
                }
            } else {
                if (seat == ownerSeat) {
                    for (Seat st : seats) {
                        if (st != null && !st.robot && st.seat != seat) {
                            ownerSeat = st.seat;
                            ownerUserId = st.userId;
                            st.ready = true;
                            break;
                        }
                    }
                }
                doUserOffline(userId);
            }
        });
    }

    // ====================== 计时与 AI 自动行动 ======================

    private void cancelTimers() {
        turnToken++;
        if (turnTimer != null) { turnTimer.cancel(false); turnTimer = null; }
        if (autoFuture != null) { autoFuture.cancel(false); autoFuture = null; }
        for (ScheduledFuture<?> f : offlineTimers.values()) f.cancel(false);
        offlineTimers.clear();
    }

    /** 当前阶段单回合时限（秒） */
    private int phaseSec() {
        AppProperties.Timers t = props.getTimers();
        if (game == null) return t.getBidSec();
        return switch (game.phase) {
            case BIDDING -> t.getBidSec();
            case DECLARE_TRUMP -> t.getDeclareSec();
            case BURY_BOTTOM -> t.getBurySec();
            case PLAYING -> t.getPlaySec();
            default -> t.getBidSec();
        };
    }

    /** 为当前行动者重置一份完整的回合计时并通知客户端 */
    private void resetDeadlineForActor() {
        deadline = System.currentTimeMillis() + phaseSec() * 1000L;
        int actor = game != null ? game.actorSeat() : -1;
        broadcast(Protocol.TURN_DEADLINE, Maps.map("deadline", deadline, "seat", actor));
    }

    private void scheduleTurn() {
        if (disposed) return;
        if (turnTimer != null) { turnTimer.cancel(false); turnTimer = null; }
        if (autoFuture != null) { autoFuture.cancel(false); autoFuture = null; }
        final int token = ++turnToken;
        if (game == null || "FINISHED".equals(status) || game.phase == GamePhase.FINISHED) return;
        int actor = game.actorSeat();
        if (actor < 0 || actor >= 4) return;
        Seat s = seats.get(actor);
        if (s == null) return;
        boolean auto = s.robot || game.trustee[actor] == 1;
        if (auto) {
            long delay = s.robot ? 900 : 400;
            autoFuture = scheduler.schedule(() -> submit(() -> safeAuto(actor, token)),
                    Instant.now().plusMillis(delay));
        } else if (!s.online) {
            // 离线/暂离玩家：不做回合超时代打，等待其回来；离线满 2 分钟由离线托管定时器接管
            return;
        } else {
            if (deadline <= System.currentTimeMillis()) resetDeadlineForActor();
            turnTimer = scheduler.schedule(() -> submit(() -> onTimeout(actor, token)), Instant.ofEpochMilli(deadline));
        }
    }

    private void onTimeout(int actor, int token) {
        if (token != turnToken || disposed || game == null) return;
        if (game.phase == GamePhase.FINISHED || !"PLAYING".equals(status)) return;
        if (game.actorSeat() != actor) return;
        if (seats.get(actor) != null && seats.get(actor).robot) {
            safeAuto(actor, token);
            return;
        }
        // 超时仍由 AI 代打当前操作，但不立即托管；连续 2 分钟没有主动操作才开启托管
        long now = System.currentTimeMillis();
        long last = (game.lastActionAt != null && actor < game.lastActionAt.length) ? game.lastActionAt[actor] : 0L;
        boolean shouldTrustee = last <= 0 || now - last >= 120_000L;
        if (shouldTrustee && game.trustee[actor] != 1) {
            game.applyTrustee(actor, true);
            broadcast(Protocol.TRUSTEE_STATE, Maps.map("seat", actor, "auto", true));
            recordEvent("TRUSTEE", Maps.map("seat", actor, "auto", true), true);
        }
        safeAuto(actor, token);
    }

    private void safeAuto(int actor, int token) {
        if (token != turnToken || disposed || game == null) return;
        if (game.actorSeat() != actor) return;
        try {
            switch (game.phase) {
                case BIDDING -> {
                    int bid = AiPlayer.chooseBid(game, actor);
                    doBid(actor, bid, true, null, -1);
                }
                case DECLARE_TRUMP -> {
                    String trump = AiPlayer.chooseTrump(game, actor);
                    doDeclare(actor, trump, true, null, -1);
                }
                case BURY_BOTTOM -> {
                    List<Integer> cards = AiPlayer.chooseBury(game, actor);
                    doBury(actor, cards, true, null, -1);
                }
                case PLAYING -> {
                    if (game.paohuzi != null) {
                        doPaohuzi(actor, game.paohuzi.step, game.paohuzi.autoChoice(game), true);
                        return;
                    }
                    List<Integer> cards = AiPlayer.choosePlay(game, actor);
                    doPlay(actor, cards, true, null, -1);
                }
                default -> {
                }
            }
        } catch (RuleException e) {
            System.err.println("[room " + roomId + "] AI action rejected (" + e.getCode() + "): " + e.getMessage());
            fallbackAuto(actor, token);
        } catch (Exception e) {
            System.err.println("[room " + roomId + "] AI action error: " + e);
            e.printStackTrace();
            fallbackAuto(actor, token);
        }
    }

    private void fallbackAuto(int actor, int token) {
        if (token != turnToken || game == null || game.actorSeat() != actor) return;
        try {
            switch (game.phase) {
                case BIDDING -> doBid(actor, game.isForcedBid(actor) ? 70 : 0, true, null, -1);
                case DECLARE_TRUMP -> doDeclare(actor, "SPADE", true, null, -1);
                case BURY_BOTTOM -> {
                    List<Integer> h = new ArrayList<>(game.hands.get(actor));
                    doBury(actor, new ArrayList<>(h.subList(0, 8)), true, null, -1);
                }
                case PLAYING -> {
                    if (game.paohuzi != null) {
                        doPaohuzi(actor, game.paohuzi.step, 0, true);
                        return;
                    }
                    List<Integer> h = game.hands.get(actor);
                    if (game.currentTrick.isEmpty()) {
                        doPlay(actor, List.of(h.get(0)), true, null, -1);
                    } else {
                        TrickPlay lead = game.currentTrick.get(0);
                        var info = new MoveValidator.LeadInfo(lead.pattern.group, lead.cardIds.size(), lead.pattern);
                        doPlay(actor, MoveValidator.generateFollowMoves(h, info, game.ctx, 1).getFirst(), true, null, -1);
                    }
                }
                default -> {
                }
            }
        } catch (Exception e) {
            System.err.println("[room " + roomId + "] fallback auto failed: " + e);
        }
    }

    // ====================== 恢复 ======================

    public void onRecovered() {
        submit(this::doRecovered);
    }

    private void doRecovered() {
        for (Seat s : seats) if (s != null) s.online = false;
        if (game == null) return;
        if (game.phase == GamePhase.FINISHED) {
            // 已结束的快照与战绩、积分一起提交过。仅回放末手才结束的牌局需要结算。
            if ("FINISHED".equals(status)) nextFirstBidSeat = game.settlement.nextFirstBidSeat;
            else finalizeGame();
            return;
        }
        status = "PLAYING";
        long now = System.currentTimeMillis();
        if (game.lastActionAt == null || game.lastActionAt.length < 4) {
            game.lastActionAt = new long[]{now, now, now, now};
        } else {
            for (int s = 0; s < 4; s++) game.lastActionAt[s] = now;
        }
        // 恢复后所有真人均处于离线：暂停推进，等待真人重新进入对局后再调度；
        // 避免玩家未回来时后台按旧 deadline 自动代叫分/代出牌
        cancelTimers();
        deadline = now + phaseSec() * 1000L;
        long grace = props.getRecovery().getOfflineGraceSec();
        cleanupFuture = scheduler.schedule(() -> submit(() -> {
            if (disposed) return;
            boolean anyOnline = false;
            for (Seat s : seats) if (s != null && !s.robot && s.online) anyOnline = true;
            if (!anyOnline && game != null && game.phase != GamePhase.FINISHED) {
                status = "ABORTED";
                cancelTimers();
                emptyAt = System.currentTimeMillis();
                try {
                    SnapshotData snap = buildSnapshotData();
                    snap.status = "ABORTED";
                    persist.await(persist.addSettle(null, snap, null), 1000);
                } catch (Exception ignored) {
                }
            }
        }), Instant.now().plusSeconds(grace));
    }

    public void dispose() {
        disposed = true;
        cancelTimers();
        if (cleanupFuture != null) cleanupFuture.cancel(false);
    }

    // ====================== 可出牌提示 ======================

    private MoveValidator.FollowHint computeHint(int seatIdx) {
        List<Integer> hand = game.hands.get(seatIdx);
        if (game.phase != GamePhase.PLAYING || game.turnSeat != seatIdx) {
            return new MoveValidator.FollowHint(new ArrayList<>(hand), List.of());
        }
        game.ensureCtx();
        if (game.currentTrick.isEmpty()) {
            return new MoveValidator.FollowHint(new ArrayList<>(hand), List.of());
        }
        TrickPlay leadPlay = game.currentTrick.get(0);
        if (leadPlay.pattern == null) {
            return new MoveValidator.FollowHint(new ArrayList<>(hand), List.of());
        }
        MoveValidator.LeadInfo info = new MoveValidator.LeadInfo(leadPlay.pattern.group,
                leadPlay.cardIds.size(), leadPlay.pattern);
        return MoveValidator.selectableFollow(hand, info, game.ctx);
    }

    private void sendLegalHint(int seatIdx) {
        if (game == null || game.paohuzi != null || game.phase != GamePhase.PLAYING || game.turnSeat != seatIdx) return;
        Seat st = seats.get(seatIdx);
        if (st == null || st.robot) return;
        MoveValidator.FollowHint hint = computeHint(seatIdx);
        TrickPlay lead = game.currentTrick.isEmpty() ? null : game.currentTrick.get(0);
        sessions.send(st.userId, Protocol.LEGAL_HINT, roomId, Maps.map(
                "seat", seatIdx, "selectable", hint.selectable(), "mandatory", hint.mandatory(),
                "leadGroup", lead != null && lead.pattern != null ? lead.pattern.group : -1,
                "mustPlayCount", lead != null ? lead.cardIds.size() : 0,
                "trickNo", game.trickNo));
    }

    // ====================== 结构化输出辅助 ======================

    private static String kindLabel(int kind) {
        return switch (kind) {
            case MoveValidator.KIND_KILL -> "毙";
            case MoveValidator.KIND_DISCARD, MoveValidator.KIND_MIXED -> "垫牌";
            default -> "跟牌";
        };
    }

    private Map<String, Object> patternSummary(Pattern p) {
        if (p == null) return null;
        return Maps.map("group", p.group, "groupLabel", com.sandaha.common.TrumpContext.groupLabel(p.group),
                "cards", p.cards, "isThrow", p.isThrow, "tractorPairs", p.tractorPairs,
                "pairs", p.pairs, "singles", p.singles, "tractorLengths", p.tractorLengths,
                "typeLabel", p.typeLabel());
    }

    private List<Map<String, Object>> playsList(TrickHistory th) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (TrickPlay tp : th.plays) {
            Map<String, Object> m = Maps.map("seat", tp.seat, "cardIds", new ArrayList<>(tp.cardIds),
                    "kind", tp.kind, "kindLabel", kindLabel(tp.kind));
            putIfNotNull(m, "pattern", patternSummary(tp.pattern));
            list.add(m);
        }
        return list;
    }
}
