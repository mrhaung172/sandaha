package com.sandaha.server.room;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.server.config.AppConfig;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.ws.Protocol;
import com.sandaha.server.ws.SessionRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.TaskScheduler;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class RoomActorTest {
    private final ObjectMapper mapper = new AppConfig().objectMapper();
    private final TaskScheduler scheduler = mock(TaskScheduler.class);
    private final PersistQueue persist = mock(PersistQueue.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final Map<Long, Map<String, Object>> snapshots = new HashMap<>();
    private final SessionRegistry sessions = new SessionRegistry(mapper, new AppProperties()) {
        @Override
        public void send(long userId, int cmd, String roomId, Map<String, Object> data) {
            if (cmd == Protocol.GAME_SNAPSHOT) snapshots.put(userId, data);
        }
    };
    private final RoomActor room = new RoomActor("room", "123456", 10, true, sessions, persist,
            mapper, new AppProperties(), scheduler, null, Runnable::run);
    private final RecoveryService recovery = new RecoveryService(jdbc, mapper, null, null, sessions, persist, null, scheduler);

    private GameEngine restoreRound() {
        room.addSeat(1, "A", false, null);
        room.addSeat(2, "B", false, null);
        room.addSeat(0, "C", true, null);
        room.addSeat(0, "D", true, null);
        var state = room.buildSnapshotObject();
        state.status = "PLAYING";
        state.game = new GameEngine();
        state.game.startNewRound("G", 1, 0, 4, 10); // 0 号位恰有 7 张常主
        room.restore(state);
        return state.game;
    }

    @Test
    void snapshotRestoresOnlyDealersBuriedCards() {
        var game = restoreRound();
        game.bid(0, 5);
        game.declareTrump(0, "HEART");
        List<Integer> buried = List.copyOf(game.hands.get(0).subList(0, 8));
        game.bury(0, buried);
        room.handleGetSnapshot(1, 1);
        room.handleGetSnapshot(2, 2);
        assertThat(snapshots.get(1L)).containsEntry("bottom", buried);
        assertThat(snapshots.get(2L)).doesNotContainKey("bottom");
    }

    @Test
    void snapshotRestoresForcedBid() {
        var game = restoreRound();
        assertThat(game.isForcedBid(0)).isTrue();
        room.handleGetSnapshot(1, 1);
        assertThat(snapshots.get(1L)).containsEntry("forced", true);
    }

    @Test
    void recoveredRoundWaitsForFirstHumanThenTakesOverMissingSeat() {
        var game = restoreRound();
        game.bid(0, 5);
        game.declareTrump(0, "NONE");
        game.bury(0, List.copyOf(game.bottom));
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        room.onRecovered();
        assertThat(tasks).hasSize(1); // 只有无人回桌的清理任务
        room.onUserOnline(2);
        assertThat(tasks).hasSize(2);
        tasks.get(1).run(); // 离线满两分钟
        assertThat(game.trustee[0]).isOne();
        tasks.get(2).run(); // AI 代出
        assertThat(game.currentTrick).hasSize(1);
        assertThat(game.turnSeat).isOne();
        assertThat(game.phase).isEqualTo(GamePhase.PLAYING);
    }

    @Test
    void replayFromBuriedSnapshotRestoresTurnAndCompletedActions() throws Exception {
        var game = restoreRound();
        game.bid(0, 5);
        game.declareTrump(0, "NONE");
        game.bury(0, List.copyOf(game.bottom));
        var state = mapper.readValue(mapper.writeValueAsBytes(room.buildSnapshotObject()), RoomSnapshot.class);
        state.eventSeq = 4;
        int card = game.hands.getFirst().getFirst();
        when(jdbc.queryForList(anyString(), eq("G"), eq(4))).thenReturn(List.of(
                Map.of("event_seq", 5L, "event_type", "PLAY", "payload",
                        mapper.writeValueAsBytes(Map.of("seat", 0, "cardIds", List.of(card)))),
                Map.of("event_seq", 6L, "event_type", "TRUSTEE", "payload",
                        mapper.writeValueAsBytes(Map.of("seat", 2, "auto", true)))));
        recovery.replayAfterSnapshot(state);
        assertThat(state.eventSeq).isEqualTo(6);
        assertThat(state.game.turnSeat).isOne();
        assertThat(state.game.currentTrick.getFirst().cardIds).containsExactly(card);
        assertThat(state.game.hands.getFirst()).hasSize(20).doesNotContain(card);
        assertThat(state.game.trustee[2]).isOne();
    }

    @Test
    void replayLastTrickScoresOverkillAndBottomOnlyOnce() throws Exception {
        var game = restoreRound();
        game.bid(0, 70);
        for (int i = 1; i < 4; i++) game.bid(i, 0);
        game.declareTrump(0, "HEART");
        game.bury(0, List.copyOf(game.bottom));
        game.bottom = List.of(2, 3, 4, 5, 6, 7, 8, 9); // 两张黑桃 10，底分 20
        game.xianTrickPoints = 35;
        // 庄家黑桃 55，闲家红桃 66 毙，方片 77 盖毙，最后一家梅花 88 垫牌。
        int[] firstIds = {0, 24, 86, 48};
        for (int i = 0; i < 4; i++) {
            game.hands.set(i, new ArrayList<>(List.of(firstIds[i], firstIds[i] + 1)));
        }
        var state = room.buildSnapshotObject();
        List<Map<String, Object>> events = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            events.add(Map.of("event_seq", i + 1, "event_type", "PLAY", "payload",
                    mapper.writeValueAsBytes(Map.of("seat", i, "cardIds", game.hands.get(i)))));
        }
        events.add(Map.of("event_seq", 5, "event_type", "TRICK_RESULT", "payload", mapper.writeValueAsBytes(Map.of())));
        when(jdbc.queryForList(anyString(), eq("G"), eq(0))).thenReturn(events);
        recovery.replayAfterSnapshot(state);
        room.restore(state);
        room.onRecovered();
        assertThat(game.lastTrick.winnerSeat).isEqualTo(2);
        assertThat(game.settlement.undercutMult).isEqualTo(2);
        assertThat(game.settlement.xianScore).isEqualTo(85); // 35 + 10 + 20 × 2
        var finished = room.buildSnapshotObject();
        assertThat(finished.status).isEqualTo("FINISHED");
        assertThat(finished.seats).extracting(s -> s.score).containsExactly(-30, 10, 10, 10);
        room.restore(finished);
        room.onRecovered();
        verify(persist, times(1)).addSettle(any(), any(), any());
        assertThat(room.buildSnapshotObject().seats).extracting(s -> s.score).containsExactly(-30, 10, 10, 10);
    }

    @Test
    void refillSeatZeroKeepsTransferredOwnership() {
        room.addSeat(1, "A", false, null);
        room.addSeat(2, "B", false, null);
        room.handleLeave(1, 1);
        assertThat(room.getOwnerUserId()).isEqualTo(2);
        room.addOrReplaceRobotSeat(3, "C");
        assertThat(room.getOwnerUserId()).isEqualTo(2);
        assertThat(room.buildSnapshotObject().seats.getFirst().ready).isFalse();
    }
}
