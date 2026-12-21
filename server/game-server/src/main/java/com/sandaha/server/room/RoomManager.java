package com.sandaha.server.room;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.sandaha.common.RuleException;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.service.UserService;
import com.sandaha.server.ws.SessionRegistry;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

@Service
public class RoomManager {
    private final Cache<String, RoomActor> rooms;
    private final Cache<String, String> codeIndex;
    private final ExecutorService virtualExecutor = Executors.newVirtualThreadPerTaskExecutor();
    private final SessionRegistry sessions;
    private final PersistQueue persist;
    private final ObjectMapper mapper;
    private final AppProperties props;
    private final TaskScheduler scheduler;
    private final AtomicLong roomSeq = new AtomicLong();

    public RoomManager(SessionRegistry sessions, PersistQueue persist, ObjectMapper mapper,
                       AppProperties props, TaskScheduler scheduler) {
        this.sessions = sessions;
        this.persist = persist;
        this.mapper = mapper;
        this.props = props;
        this.scheduler = scheduler;
        this.codeIndex = Caffeine.newBuilder()
                .maximumSize(4096)
                .expireAfterAccess(2, TimeUnit.HOURS)
                .build();
        this.rooms = Caffeine.newBuilder()
                .maximumSize(5000)
                .expireAfterAccess(2, TimeUnit.HOURS)
                .recordStats()
                .evictionListener((String id, RoomActor actor, com.github.benmanes.caffeine.cache.RemovalCause cause) -> {
                    if (actor != null) {
                        actor.dispose();
                        codeIndex.invalidate(actor.roomCode);
                    }
                })
                .build();
    }

    @PostConstruct
    public void startCleanup() {
        scheduler.scheduleAtFixedRate(this::cleanup, Instant.now().plusSeconds(60), java.time.Duration.ofSeconds(60));
    }

    @PreDestroy
    public void shutdown() {
        virtualExecutor.shutdownNow();
        rooms.invalidateAll();
    }

    private static final long EMPTY_ROOM_RETENTION_MS = 60 * 60 * 1000L;

    private void cleanup() {
        try {
            long now = System.currentTimeMillis();
            for (RoomActor r : new ArrayList<>(rooms.asMap().values())) {
                String st = r.getStatus();
                long idle = now - r.getLastActiveAt();
                if (r.isEmpty() || "ABORTED".equals(st) || !r.hasHuman()) {
                    // 房间无人后保留 1 小时再销毁
                    long emptyAt = r.getEmptyAt() > 0 ? r.getEmptyAt() : r.getLastActiveAt();
                    if (now - emptyAt >= EMPTY_ROOM_RETENTION_MS) removeRoom(r.roomId);
                } else if (!r.hasOnlineHuman() && ("WAITING".equals(st) || "FINISHED".equals(st))) {
                    // 等待/已结束房间全部离线后同样保留 1 小时
                    if (idle >= EMPTY_ROOM_RETENTION_MS) removeRoom(r.roomId);
                } else if ("WAITING".equals(st) && idle > 30 * 60 * 1000L) {
                    removeRoom(r.roomId);
                } else if ("FINISHED".equals(st) && idle > 10 * 60 * 1000L) {
                    removeRoom(r.roomId);
                }
            }
        } catch (Exception e) {
            System.err.println("[room-manager] cleanup error: " + e.getMessage());
        }
    }

    public RoomActor createRoom(UserService.User user, int baseStake, int aiSeats, String aiLevel, boolean fillAi,
                                String gameType, boolean redBlack) {
        int active = (int) rooms.asMap().values().stream()
                .filter(r -> !"WAITING".equals(r.getStatus())).count();
        if (active >= props.getMaxActiveRooms()) {
            throw new RuleException(20007, "服务器房间数已达上限，请稍后再试");
        }
        String roomId = "R" + Long.toString(System.currentTimeMillis(), 36)
                + Integer.toString(ThreadLocalRandom.current().nextInt(1296), 36) + "-" + roomSeq.incrementAndGet();
        String code = generateRoomCode();
        RoomActor actor = new RoomActor(roomId, code, baseStake, fillAi, sessions, persist, mapper, props, scheduler, this, virtualExecutor);
        actor.setAiLevel(aiLevel);
        actor.gameType = gameType;
        actor.redBlack = redBlack;
        actor.addSeat(user.id(), user.nickname(), false, null);
        for (int i = 0; i < aiSeats; i++) {
            actor.addSeat(0L, aiName(i), true, aiLevel == null ? "L1" : aiLevel);
        }
        rooms.put(roomId, actor);
        codeIndex.put(code, roomId);
        return actor;
    }

    private String aiName(int idx) {
        String[] names = {"AI·湘妹", "AI·老倌", "AI·满哥"};
        return names[Math.floorMod(idx, names.length)];
    }

    private String generateRoomCode() {
        for (int i = 0; i < 100; i++) {
            String code = String.valueOf(100000 + ThreadLocalRandom.current().nextInt(900000));
            if (codeIndex.getIfPresent(code) == null) return code;
        }
        return String.valueOf(System.currentTimeMillis() % 1000000);
    }

    public RoomActor joinRoom(UserService.User user, String codeOrId) {
        if (codeOrId == null || codeOrId.isBlank()) throw new RuleException(20001, "房间不存在");
        String input = codeOrId.trim();
        String roomId = codeIndex.getIfPresent(input);
        if (roomId == null) roomId = rooms.asMap().containsKey(input) ? input : null;
        if (roomId == null) throw new RuleException(20001, "房间不存在或已解散");
        RoomActor actor = rooms.getIfPresent(roomId);
        if (actor == null) throw new RuleException(20001, "房间不存在或已解散");
        synchronized (actor) {
            if ("ABORTED".equals(actor.getStatus())) throw new RuleException(20001, "房间不存在或已解散");
            if (actor.hasUser(user.id())) return actor;
            if (!"WAITING".equals(actor.getStatus())) throw new RuleException(20005, "对局进行中或已结束，无法加入");
            int seat = actor.addOrReplaceRobotSeat(user.id(), user.nickname());
            if (seat < 0) throw new RuleException(20002, "房间已满");
        }
        return actor;
    }

    /** 房间列表（search: 房间号 / 房主昵称 / 房间ID） */
    public List<java.util.Map<String, Object>> listWaitingRooms(String keyword, String gameType) {
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        List<RoomActor> list = new ArrayList<>();
        for (RoomActor r : rooms.asMap().values()) {
            if (!"WAITING".equals(r.getStatus()) || !r.gameType.equals(gameType)) continue;
            if (!r.hasHuman()) continue;
            if (!r.hasOnlineHuman()) continue; // 无人在线的遗留房间不在大厅展示
            if (!kw.isEmpty()) {
                String code = r.roomCode == null ? "" : r.roomCode.toLowerCase();
                String owner = r.getOwnerNickname() == null ? "" : r.getOwnerNickname().toLowerCase();
                String id = r.roomId == null ? "" : r.roomId.toLowerCase();
                if (!code.contains(kw) && !owner.contains(kw) && !id.contains(kw)) continue;
            }
            list.add(r);
        }
        list.sort((a, b) -> Long.compare(b.getCreatedAt(), a.getCreatedAt()));
        List<java.util.Map<String, Object>> out = new ArrayList<>();
        for (RoomActor r : list) {
            out.add(r.summary());
            if (out.size() >= 60) break;
        }
        return out;
    }

    public RoomActor get(String roomId) {
        if (roomId == null) return null;
        return rooms.getIfPresent(roomId);
    }

    /** 按房间号或房间ID查找 */
    public RoomActor findByCodeOrId(String codeOrId) {
        if (codeOrId == null || codeOrId.isBlank()) return null;
        String input = codeOrId.trim();
        String roomId = codeIndex.getIfPresent(input);
        if (roomId == null) roomId = rooms.asMap().containsKey(input) ? input : null;
        return roomId == null ? null : rooms.getIfPresent(roomId);
    }

    public void removeRoom(String roomId) {
        RoomActor actor = rooms.getIfPresent(roomId);
        if (actor != null) {
            codeIndex.invalidate(actor.roomCode);
        }
        rooms.invalidate(roomId);
    }

    public void registerRecovered(RoomActor actor) {
        rooms.put(actor.roomId, actor);
        codeIndex.put(actor.roomCode, actor.roomId);
    }

    public List<RoomActor> allRooms() {
        return new ArrayList<>(rooms.asMap().values());
    }

    public int roomCount() { return (int) rooms.estimatedSize(); }

    public java.util.concurrent.Executor virtualExecutor() { return virtualExecutor; }

    public int waitingCount() {
        int c = 0;
        for (RoomActor r : rooms.asMap().values()) if ("WAITING".equals(r.getStatus())) c++;
        return c;
    }
}
