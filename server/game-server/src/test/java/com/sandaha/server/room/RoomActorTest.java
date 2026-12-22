package com.sandaha.server.room;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.common.MoveValidator;
import com.sandaha.common.paohuzi.PaohuziRound;
import com.sandaha.server.config.AppConfig;
import com.sandaha.server.config.AppProperties;
import com.sandaha.server.persist.PersistQueue;
import com.sandaha.server.ws.Protocol;
import com.sandaha.server.ws.SessionRegistry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
    private final Map<Long, Map<String, Object>> legalHints = new HashMap<>();
    private final List<Long> callRecipients = new ArrayList<>();
    private final SessionRegistry sessions = new SessionRegistry(mapper, new AppProperties()) {
        @Override
        public void send(long userId, int cmd, String roomId, Map<String, Object> data) {
            if (cmd == Protocol.GAME_SNAPSHOT) snapshots.put(userId, data);
            if (cmd == Protocol.LEGAL_HINT) legalHints.put(userId, data);
            if (cmd == Protocol.BIG_CALLED) callRecipients.add(userId);
        }
    };
    private final RoomActor room = new RoomActor("room", "123456", 10, 8, sessions, persist,
            mapper, new AppProperties(), scheduler, null, Runnable::run);
    private final RecoveryService recovery = new RecoveryService(jdbc, mapper, null, null, sessions, persist, null, scheduler);

    private GameEngine restoreRound() {
        room.addSeat(1, "A", false, null);
        room.addSeat(2, "B", false, null);
        room.addSeat(0, "C", true, null);
        room.addSeat(0, "D", true, null);
        var state = room.buildSnapshotObject();
        state.status = "PLAYING";
        state.roundNo = 8;
        state.game = new GameEngine();
        state.game.startNewRound("G", 8, 0, 4, 10); // 0 号位恰有 7 张常主
        room.restore(state);
        return state.game;
    }

    @Test
    void manualTurnsHaveReminderDeadlinesButOnlyTrusteeSchedulesPlay() {
        startFourPlayers(room);
        var state = room.buildSnapshotObject();
        var g = state.game;
        int seat = g.firstBidSeat;
        long user = seat + 1L;
        assertThat(state.deadline - state.savedAt).isBetween(59000L, 60000L);
        room.handleBid(user, 5, 1);
        state = room.buildSnapshotObject();
        assertThat(state.deadline - state.savedAt).isBetween(59000L, 60000L);
        room.handleDeclare(user, "SPADE", 2);
        state = room.buildSnapshotObject();
        assertThat(state.deadline - state.savedAt).isBetween(89000L, 90000L);
        room.handleBury(user, List.copyOf(g.bottom), 3);
        state = room.buildSnapshotObject();
        assertThat(state.deadline - state.savedAt).isBetween(59000L, 60000L);
        verifyNoInteractions(scheduler);
        room.handleTrustee(user, true, 4);
        verify(scheduler).schedule(any(Runnable.class), any(Instant.class));
    }

    @Test
    void voidDefenderCanKeepTrumpPairAndSloughTwoSideCards() {
        startFourPlayers(room);
        GameEngine g = room.buildSnapshotObject().game;
        g.bid(g.firstBidSeat, 5);
        g.declareTrump(g.dealerSeat, "HEART");
        g.bury(g.dealerSeat, List.copyOf(g.bottom));
        g.turnSeat = g.leaderSeat = g.dealerSeat = 0;
        // 黑桃 55 首出。第二家有红桃 88，第三家有红桃 99，均已断黑桃。
        g.hands.set(0, new ArrayList<>(List.of(0, 1, 2, 3)));
        g.hands.set(1, new ArrayList<>(List.of(26, 27, 44, 68)));
        g.hands.set(2, new ArrayList<>(List.of(28, 29, 46, 47)));
        g.hands.set(3, new ArrayList<>(List.of(4, 5, 30, 31)));
        room.handlePlay(1, List.of(0, 1), 1);
        room.handleGetSnapshot(2, 2);
        for (var hint : List.of(legalHints.get(2L), snapshots.get(2L))) {
            assertThat(hint.get("leadGroup")).isEqualTo(1);
            assertThat(hint.get("selectable")).isEqualTo(g.hands.get(1));
            assertThat(hint.get("mandatory")).isEqualTo(List.of());
        }
        room.handlePlay(2, List.of(44, 68), 3);
        assertThat(g.hands.get(1)).containsExactly(26, 27);
        assertThat(g.currentTrick.get(1).kind).isEqualTo(MoveValidator.KIND_MIXED);
        room.handlePlay(3, List.of(28, 29), 4);
        assertThat(g.currentTrick.get(2).kind).isEqualTo(MoveValidator.KIND_KILL);
        room.handlePlay(4, List.of(30, 31), 5); // 有黑桃对，不能绕过它用主牌。
        assertThat(g.turnSeat).isEqualTo(3);
        room.handlePlay(4, List.of(4, 5), 6);
        assertThat(g.lastTrick.winnerSeat).isEqualTo(2);
        assertThat(g.lastTrick.points).isEqualTo(15);
    }

    @Test
    void bigCallIsPrivateToDefendersAndIndependentOfTurnAndStrength() {
        startFourPlayers(room);
        var g = room.buildSnapshotObject().game;
        g.bid(g.firstBidSeat, 5);
        g.declareTrump(g.dealerSeat, "NONE");
        g.bury(g.dealerSeat, List.copyOf(g.bottom));
        g.dealerSeat = 1;
        g.turnSeat = g.leaderSeat = 0;
        int[] cards = {0, 16, 2, 4}; // 庄家第二位出黑桃 A，牌力最大。
        for (int i = 0; i < 4; i++) g.hands.set(i, new ArrayList<>(List.of(cards[i], 22 + i)));
        room.handlePlay(1, List.of(0), 1);
        room.handleCallBig(3, g.gameId, 1, 2);
        assertThat(callRecipients).isEmpty();
        room.handlePlay(2, List.of(16), 3);
        long deadline = room.buildSnapshotObject().deadline;
        room.handleCallBig(2, g.gameId, 1, 4);
        room.handleCallBig(3, "old", 1, 5);
        room.handleCallBig(3, g.gameId, 2, 6);
        assertThat(callRecipients).isEmpty();
        room.handleCallBig(1, g.gameId, 1, 7); // 已出小牌
        room.handleCallBig(1, g.gameId, 1, 8); // 同轮不重复
        room.handleCallBig(4, g.gameId, 1, 9); // 还没轮到
        room.handleCallBig(3, g.gameId, 1, 10); // 正在出牌
        assertThat(callRecipients).containsExactly(1L, 3L, 4L, 1L, 3L, 4L, 1L, 3L, 4L);
        assertThat(g.turnSeat).isEqualTo(2);
        assertThat(g.currentTrick).hasSize(2);
        assertThat(room.buildSnapshotObject().deadline).isEqualTo(deadline);
        room.handleGetSnapshot(2, 11);
        room.handleGetSnapshot(3, 12);
        assertThat(snapshots.get(2L)).doesNotContainKey("bigCalls");
        assertThat(snapshots.get(3L)).containsEntry("bigCalls", List.of(0, 3, 2));
        room.handlePlay(3, List.of(2), 13);
        room.handlePlay(4, List.of(4), 14);
        assertThat(g.bigCalls).isEmpty();
        assertThat(g.lastTrick.winnerSeat).isEqualTo(1);
    }

    @Test
    void paohuziRoundRestoresPrivateChoicesAndRoomRules() throws Exception {
        room.gameType = "paohuzi";
        assertThat(room.summary()).containsEntry("redBlack", true);
        room.redBlack = false;
        startFourPlayers(room);
        var before = mapper.readValue(mapper.writeValueAsBytes(room.buildSnapshotObject()), RoomSnapshot.class);
        assertThat(before.gameType).isEqualTo("paohuzi");
        assertThat(before.redBlack).isFalse();
        var g = before.game;
        room.handleCallBig(1, g.gameId, g.trickNo, 0);
        assertThat(callRecipients).isEmpty();
        int actor = g.turnSeat;
        for (long user = 1; user <= 4; user++) {
            var snapshot = snapshots.get(user);
            assertThat(snapshot).containsEntry("redBlack", false).doesNotContainKeys("bottom", "pile", "hands");
            var view = (PaohuziRound.View) snapshot.get("paohuzi");
            assertThat(view.remaining()).isEqualTo(23);
            assertThat(view.choices().isEmpty()).isEqualTo(user - 1 != actor);
        }
        room.handlePaohuzi(actor + 1L, g.gameId, 0, 0, 1);
        when(jdbc.queryForList(anyString(), eq(g.gameId), eq(1))).thenReturn(List.of(Map.of(
                "event_seq", 2L, "event_type", "PAOHUZI_ACTION",
                "payload", mapper.writeValueAsBytes(Map.of("seat", actor, "step", 0, "choice", 0)))));
        recovery.replayAfterSnapshot(before);
        assertThat(g.paohuzi.step).isOne();
        assertThat(g.paohuzi.redBlack).isFalse();
        assertThat(g.hands).isEqualTo(room.buildSnapshotObject().game.hands);
        assertThat(g.paohuzi.view(actor)).isEqualTo(room.buildSnapshotObject().game.paohuzi.view(actor));
    }

    @Test
    void recoveredDrawIsAutomaticAndStopsForAnotherPlayersOffer() {
        var g = restoreRound();
        room.gameType = "paohuzi";
        var p = new PaohuziRound();
        g.startNewRound("auto", 8, 0, 21, 10, p);
        g.hands.set(0, List.of(8));
        g.hands.set(1, List.of(2, 3, 4, 4, 5, 14, 19));
        g.hands.set(2, List.of(0, 1));
        g.hands.set(3, List.of(7, 8));
        p.pile = new ArrayList<>(List.of(4, 10, 11));
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(0, List.of(new PaohuziRound.Choice("摸牌", List.of()))));
        g.turnSeat = 0;
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        room.onRecovered();
        room.onUserOnline(2);
        room.onUserOnline(1);
        assertThat(p.view(0).choices()).isEmpty();
        room.handlePaohuzi(1, g.gameId, 0, 0, 1);
        assertThat(p.step).isZero();
        tasks.getLast().run();
        assertThat(p.pile).containsExactly(10, 11);
        assertThat(p.view(1).source()).isZero();
        assertThat(p.view(1).drawn()).isTrue();
        assertThat(p.view(1).autoDraw()).isFalse();
        var choices = p.view(1).choices();
        assertThat(choices).extracting(PaohuziRound.Choice::action).contains("吃", "碰", "过");
        room.handlePaohuzi(2, g.gameId, 1, choices.size() - 1, 2);
        assertThat(p.discards.get(0)).containsExactly(4);
        assertThat(p.discards.get(1)).isEmpty();
        assertThat(p.view(1).autoDraw()).isTrue();
        tasks.getLast().run();
        assertThat(p.view(1).source()).isOne();
        assertThat(p.pile).containsExactly(11);
    }

    @Test
    void mandatoryPaoRunsAutomaticallyWithoutManualClick() {
        var g = restoreRound();
        room.gameType = "paohuzi";
        var p = new PaohuziRound();
        g.startNewRound("auto-pao", 8, 0, 21, 10, p);
        g.hands.set(0, new ArrayList<>(List.of(0, 2, 4, 5, 6, 7, 8, 9, 10)));
        g.hands.set(1, new ArrayList<>(List.of(3, 5, 8)));
        g.hands.set(2, new ArrayList<>(List.of(3, 5, 8)));
        g.hands.set(3, new ArrayList<>(List.of(3, 5, 8)));
        p.melds.get(0).add(new com.sandaha.common.paohuzi.PaohuziRules.Meld(
                com.sandaha.common.paohuzi.PaohuziRules.Kind.PENG, List.of(1, 1, 1)));
        p.pile = new ArrayList<>(List.of(1, 12));
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(1, List.of(new PaohuziRound.Choice("摸牌", List.of()))));
        g.turnSeat = 1;
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        room.onRecovered();
        room.onUserOnline(1);
        room.onUserOnline(2);
        tasks.getLast().run(); // 1 号位自动摸出小二
        assertThat(g.turnSeat).isZero();
        assertThat(p.awaitingAuto()).isTrue();
        assertThat(p.view(0).choices()).isEmpty();
        room.handlePaohuzi(1, g.gameId, p.step, 0, 1); // 自动阶段拒绝手动点击
        assertThat(p.step).isEqualTo(1);
        tasks.getLast().run(); // 0 号位自动跑起小二
        assertThat(p.lastAction).isEqualTo("跑");
        assertThat(p.lastSeat).isZero();
        assertThat(p.view(1).lastCards()).containsExactly(1, 1, 1, 1);
        assertThat(p.view(0).choices()).extracting(PaohuziRound.Choice::action).containsOnly("出牌");
    }

    @Test
    void paohuziRestoresCombinedOfferAndReservedEat() throws Exception {
        var game = restoreRound();
        room.gameType = "paohuzi";
        var p = new PaohuziRound();
        // 1 号位翻伍时，2 号位可碰可吃，翻牌者也能吃。
        game.startNewRound("P", 1, 0, 13, 1, p);
        while (p.step < 11) p.act(game, game.turnSeat, p.step, p.autoChoice(game));
        var before = mapper.readValue(mapper.writeValueAsBytes(room.buildSnapshotObject()), RoomSnapshot.class);
        var choices = before.game.paohuzi.view(2).choices();
        assertThat(choices).extracting(PaohuziRound.Choice::action).containsExactly("碰", "吃", "过");
        when(jdbc.queryForList(anyString(), eq("P"), eq(0))).thenReturn(List.of(Map.of(
                "event_seq", 1L, "event_type", "PAOHUZI_ACTION",
                "payload", mapper.writeValueAsBytes(Map.of("seat", 2, "step", 11, "choice", 1)))));
        recovery.replayAfterSnapshot(before);
        var resumed = mapper.readValue(mapper.writeValueAsBytes(before), RoomSnapshot.class).game;
        var phz = resumed.paohuzi;
        assertThat(resumed.turnSeat).isEqualTo(1);
        assertThat(phz.view(2).choices()).isEmpty();
        assertThat(phz.reservedEat).isEqualTo(choices.get(1));
        phz.act(resumed, 1, phz.step, phz.view(1).choices().size() - 1);
        assertThat(phz.reservedEat).isNull();
        assertThat(resumed.turnSeat).isEqualTo(2);
        assertThat(phz.view(2).choices()).extracting(PaohuziRound.Choice::action).containsOnly("出牌");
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
                        mapper.writeValueAsBytes(Map.of("seat", 2, "auto", true))),
                Map.of("event_seq", 7L, "event_type", "CALL_BIG", "payload",
                        mapper.writeValueAsBytes(Map.of("seat", 3)))));
        recovery.replayAfterSnapshot(state);
        assertThat(state.eventSeq).isEqualTo(7);
        assertThat(state.game.bigCalls).containsExactly(3);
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
        room.addSeat(3, "C", false, null);
        assertThat(room.getOwnerUserId()).isEqualTo(2);
        assertThat(room.buildSnapshotObject().seats.getFirst().ready).isFalse();
    }

    private void startFourPlayers(RoomActor actor) {
        for (int user = 1; user <= 4; user++) {
            actor.addSeat(user, "P" + user, false, null);
            if (user > 1) actor.handleReady(user, true, -1);
        }
        actor.handleStartGame(1, -1);
    }

    @Test
    void multiplayerRequiresFullOnlineAndReadySeats() {
        room.addSeat(1, "A", false, null);
        room.handleStartGame(1, -1);
        assertThat(room.joinedCount()).isEqualTo(1);
        assertThat(room.summary()).containsEntry("totalRounds", 8).doesNotContainKey("fillAi");
        for (int i = 2; i <= 4; i++) room.addSeat(i, "P" + i, false, null);
        room.handleStartGame(1, -1);
        assertThat(room.getStatus()).isEqualTo("WAITING");
        for (int i = 2; i <= 4; i++) room.handleReady(i, true, -1);
        room.onUserOffline(3);
        room.handleStartGame(1, -1);
        assertThat(room.getStatus()).isEqualTo("WAITING");
        room.onUserOnline(3);
        room.handleStartGame(1, -1);
        assertThat(room.getRoundNo()).isOne();
    }

    @ParameterizedTest
    @CsvSource({"sandaha,8,1", "paohuzi,8,5", "sandaha,16,5", "paohuzi,32,10"})
    void automaticallyPlaysExactlyTheSelectedRounds(String gameType, int rounds, int stake) {
        var actor = new RoomActor("room", "123456", stake, rounds, sessions, persist,
                mapper, new AppProperties(), scheduler, null, Runnable::run);
        actor.gameType = gameType;
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        startFourPlayers(actor);
        int[] totals = new int[4];
        int next = -1;
        for (int i = 1; i <= rounds; i++) {
            var g = actor.buildSnapshotObject().game;
            assertThat(g.roundNo).isEqualTo(i);
            assertThat(g.baseStake).isEqualTo(stake);
            if (i > 1) assertThat(g.firstBidSeat).isEqualTo(next);
            if (g.paohuzi == null) {
                actor.handleBid(g.firstBidSeat + 1, 5, -1);
                actor.handleSurrender(g.dealerSeat + 1, -1);
            } else {
                for (int step = 0; g.phase != GamePhase.FINISHED && step < 300; step++) {
                    if (g.paohuzi.awaitingAuto()) tasks.getLast().run();
                    else actor.handlePaohuzi(g.turnSeat + 1, g.gameId, g.paohuzi.step, g.paohuzi.autoChoice(g), -1);
                }
            }
            assertThat(g.phase).isEqualTo(GamePhase.FINISHED);
            next = g.settlement.nextFirstBidSeat;
            var snapshot = actor.buildSnapshotObject();
            assertThat(snapshot.totalRounds).isEqualTo(rounds);
            for (int s = 0; s < 4; s++) {
                totals[s] += g.settlement.perSeatDelta[s];
                assertThat(snapshot.seats.get(s).score).isEqualTo(totals[s]);
            }
            actor.handleStartGame(1, -1);
            assertThat(actor.getRoundNo()).isEqualTo(i);
            if (i < rounds) {
                assertThat(actor.getStatus()).isEqualTo("SETTLING");
                assertThat(snapshot.deadline - snapshot.savedAt).isBetween(7000L, 8000L);
                actor.handleNextRound(1, g.gameId, -1);
                assertThat(actor.buildSnapshotObject().deadline).isEqualTo(snapshot.deadline);
                tasks.getLast().run();
            } else {
                actor.handleNextRound(1, g.gameId, -1);
                assertThat(actor.getStatus()).isEqualTo("FINISHED");
                assertThat(snapshot.deadline).isZero();
                actor.handleLeave(1, -1);
                assertThat(actor.getStatus()).isEqualTo("FINISHED");
                assertThat(actor.joinedCount()).isEqualTo(4);
            }
        }
        verify(persist, times(rounds)).addSettle(any(), any(), any());
    }

    @Test
    void nextRoundNeedsEveryOnlineHumanAndResetsAfterDealing() {
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        startFourPlayers(room);
        var first = room.buildSnapshotObject().game;
        room.handleBid(first.firstBidSeat + 1, 5, -1);
        room.handleSurrender(first.dealerSeat + 1, -1);
        var originalTimer = tasks.getLast();
        for (long user : List.of(2L, 2L, 3L, 4L)) room.handleNextRound(user, first.gameId, -1);
        assertThat(room.getRoundNo()).isOne();
        assertThat(room.buildSnapshotObject().seats).extracting(s -> s.ready).containsExactly(false, true, true, true);
        room.handleNextRound(1, first.gameId, -1);
        assertThat(room.getRoundNo()).isEqualTo(2);
        var second = room.buildSnapshotObject().game;
        assertThat(second.firstBidSeat).isEqualTo(first.settlement.nextFirstBidSeat);
        room.handleBid(second.firstBidSeat + 1, 5, -1);
        room.handleSurrender(second.dealerSeat + 1, -1);
        originalTimer.run();
        room.handleNextRound(1, first.gameId, -1);
        assertThat(room.getStatus()).isEqualTo("SETTLING");
        assertThat(room.buildSnapshotObject().seats).allMatch(s -> !s.ready);
        room.onUserOffline(4);
        room.handleNextRound(1, second.gameId, -1);
        room.handleNextRound(2, second.gameId, -1);
        assertThat(room.getRoundNo()).isEqualTo(2);
        room.onUserOffline(3);
        assertThat(room.getRoundNo()).isEqualTo(3);
        verify(persist, times(2)).addSettle(any(), any(), any());
    }

    @Test
    void practiceNeedsOnlyOneClick() {
        room.addSeat(1, "A", false, null);
        for (int i = 1; i <= 3; i++) room.addSeat(0, "AI" + i, true, null);
        room.handleStartGame(1, -1);
        var game = room.buildSnapshotObject().game;
        game.bid(game.firstBidSeat, 5);
        game.surrender(game.dealerSeat);
        room.onRecovered();
        room.onUserOnline(1);
        room.handleNextRound(1, game.gameId, -1);
        assertThat(room.getRoundNo()).isEqualTo(2);
        assertThat(room.getStatus()).isEqualTo("PLAYING");
    }

    @Test
    void offlineTrusteeContinuesIntoNextRoundUntilPlayerReturns() {
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        startFourPlayers(room);
        var g = room.buildSnapshotObject().game;
        room.handleBid(g.firstBidSeat + 1, 5, -1);
        int absent = (g.dealerSeat + 1) % 4;
        room.onUserOffline(absent + 1);
        tasks.getLast().run();
        assertThat(g.trustee[absent]).isOne();
        room.handleSurrender(g.dealerSeat + 1, -1);
        tasks.getLast().run();
        var next = room.buildSnapshotObject().game;
        assertThat(next.roundNo).isEqualTo(2);
        assertThat(next.trustee[absent]).isOne();
        room.onUserOnline(absent + 1);
        assertThat(next.trustee[absent]).isZero();
    }

    @Test
    void recoveryBetweenRoundsKeepsScoresAndSchedulesOnceOnReturn() throws Exception {
        startFourPlayers(room);
        var game = room.buildSnapshotObject().game;
        room.handleBid(game.firstBidSeat + 1, 5, -1);
        room.handleSurrender(game.dealerSeat + 1, -1);
        var saved = mapper.readValue(mapper.writeValueAsBytes(room.buildSnapshotObject()), RoomSnapshot.class);
        var restored = new RoomActor(saved.roomId, saved.roomCode, saved.baseStake, saved.totalRounds,
                sessions, persist, mapper, new AppProperties(), scheduler, null, Runnable::run);
        restored.restore(saved);
        List<Runnable> tasks = new ArrayList<>();
        when(scheduler.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            tasks.add(call.getArgument(0));
            return mock(ScheduledFuture.class);
        });
        restored.onRecovered();
        restored.onUserOnline(1);
        restored.onUserOnline(2);
        assertThat(snapshots.get(2L)).containsEntry("status", "SETTLING")
                .containsEntry("totalRounds", 8).containsEntry("deadline", saved.deadline);
        assertThat(tasks).hasSize(2); // 无人回桌清理、开下一局
        tasks.getLast().run();
        assertThat(restored.getRoundNo()).isEqualTo(2);
        assertThat(restored.buildSnapshotObject().seats).extracting(s -> s.score)
                .containsExactlyElementsOf(saved.seats.stream().map(s -> s.score).toList());
        verify(persist, times(1)).addSettle(any(), any(), any());
    }
}
