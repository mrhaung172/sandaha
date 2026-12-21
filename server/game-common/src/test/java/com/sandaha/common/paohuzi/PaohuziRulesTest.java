package com.sandaha.common.paohuzi;

import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.common.RuleException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Random;

import static com.sandaha.common.paohuzi.PaohuziRules.*;
import static org.junit.jupiter.api.Assertions.*;

class PaohuziRulesTest {
    @Test
    void scoreBoundariesAndDiscardLiability() {
        assertThrows(IllegalArgumentException.class, () -> score(5, 0, true, true, 1, 0, -1));
        for (int h = 6; h <= 14; h++) {
            int units = h < 9 ? 1 : h < 12 ? 2 : 3;
            assertEquals(units, score(h, 4, true, false, 1, 0, -1).units());
        }
        int[] factors = {5, 3, 1, 1, 1, 1, 1, 1, 2, 2, 4, 4, 4, 4, 4, 4};
        for (int red = 0; red < factors.length; red++) {
            var win = score(9, red, true, true, 10, 2, -1);
            int pay = 40 * factors[red];
            assertArrayEquals(new int[]{-pay, -pay, 3 * pay, -pay}, win.delta());
            assertArrayEquals(new int[]{-40, -40, 120, -40}, score(9, red, false, true, 10, 2, -1).delta());
            assertArrayEquals(new int[]{0, -60, 60, 0}, score(9, red, false, false, 10, 2, 1).delta());
        }
        assertArrayEquals(new int[]{-12, 0, 0, 12}, score(6, 10, true, false, 1, 3, 0).delta());
    }

    @Test
    void deckWinKeepsSelfDrawBonusWithOrWithoutColors() {
        for (boolean enabled : List.of(false, true)) {
            for (int drawingSeat : List.of(0, 1)) {
                var g = new GameEngine();
                var p = new PaohuziRound();
                p.redBlack = enabled;
                g.startNewRound("P", 1, 0, 21, 1, p);
                // 小二、七、十各一坎，大贰一坎，加上三四等五。共 15 胡，12 红。
                g.hands.set(0, new ArrayList<>(List.of(1,1,1,2,3,6,6,6,9,9,9,11,11,11)));
                for (int i = 1; i < 4; i++) g.hands.set(i, List.of(7,8));
                p.pile = new ArrayList<>(List.of(4));
                g.turnSeat = drawingSeat;
                p.pending.clear();
                p.pending.add(new PaohuziRound.Offer(drawingSeat, List.of(new PaohuziRound.Choice("摸牌"))));
                p.act(g, drawingSeat, 0, 0);
                assertEquals("胡", p.view(0).choices().getFirst().action());
                p.act(g, 0, 1, 0);
                assertEquals(12, p.score.reds());
                assertEquals(15, p.score.huxi());
                assertEquals(enabled ? "大红" : "平胡", p.score.pattern());
                assertEquals(drawingSeat == 0, p.score.selfDraw());
                assertEquals(-1, p.score.payer());
                int each = 4 * (enabled ? 4 : 1) * (drawingSeat == 0 ? 2 : 1);
                assertArrayEquals(new int[]{3 * each, -each, -each, -each}, g.settlement.perSeatDelta);
            }
        }
    }

    @Test
    void completedWeiShowsTopCardToAllPlayersAndKeepsTheRealCards() {
        var g = new GameEngine();
        var p = new PaohuziRound();
        g.startNewRound("P", 1, 0, 21, 1, p);
        g.hands.set(0, new ArrayList<>(List.of(0,0,1,2,3,4,5,6,7,8,9,10,11,12)));
        p.pile.addFirst(0);
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(0, List.of(new PaohuziRound.Choice("摸牌"))));
        p.act(g, 0, 0, 0);
        assertEquals(0, p.view(0).face());
        assertTrue(p.awaitingAuto());
        assertTrue(p.view(0).autoAction());
        assertTrue(p.view(0).choices().isEmpty());
        assertEquals("偎", p.pending.getFirst().choices().getFirst().action());
        assertEquals(-2, p.view(1).face());
        p.act(g, 0, 1, 0);
        for (int seat = 0; seat < 4; seat++) {
            var view = p.view(seat);
            assertEquals(List.of(0, -1, -1), view.melds().getFirst().getFirst().cards());
            assertEquals(List.of(0, -1, -1), view.lastCards());
        }
        assertEquals(List.of(0, 0, 0), p.melds.getFirst().getFirst().cards());
        assertEquals(List.of(0, 0, 0), p.lastCards);
        assertEquals(3, p.view(0).points());
    }

    @Test
    void weiShowsFirstCardAtSettlementButScoresAllThreeRedCards() {
        var g = new GameEngine();
        var p = new PaohuziRound();
        g.startNewRound("W", 1, 2, 21, 1, p);
        g.hands.set(2, new ArrayList<>(List.of(0,0,0,1,1,1,6,6,6,9,9,9,11,11)));
        p.pile.addFirst(11);
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(2, List.of(new PaohuziRound.Choice("摸牌"))));
        p.act(g, 2, p.step, 0);
        p.act(g, 2, p.step, 0);
        assertEquals("偎", p.lastAction);
        for (int seat = 0; seat < 4; seat++) {
            assertEquals(List.of(11, -1, -1), p.view(seat).lastCards());
            assertEquals(List.of(11, -1, -1), p.view(seat).melds().get(2).getFirst().cards());
        }
        assertEquals(6, p.view(2).points());
        p.act(g, 2, p.step, 0);
        assertEquals(18, p.score.huxi());
        assertEquals(12, p.score.reds());
        assertEquals("大红", p.score.pattern());
        for (int seat = 0; seat < 4; seat++) {
            var shown = p.view(seat).winning();
            assertEquals(List.of(11, -1, -1), shown.getFirst().cards());
            assertEquals(List.of(0, 0, 0), shown.get(1).cards());
        }
    }

    @Test
    void mandatoryWeiTiQitiAndPaoAreMarkedAutoWithoutManualChoices() {
        // 起提自动
        var g = new GameEngine();
        var p = new PaohuziRound();
        g.startNewRound("Q", 1, 0, 21, 1, p);
        g.hands.set(0, new ArrayList<>(List.of(3,3,3,3,1,2,4,5,6,7,8,9,10,11,12)));
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(0, List.of(new PaohuziRound.Choice("起提", List.of(3)))));
        assertTrue(p.awaitingAuto());
        assertTrue(p.view(0).autoAction());
        assertTrue(p.view(0).choices().isEmpty());
        p.act(g, 0, p.step, 0);
        assertEquals("起提", p.lastAction);
        assertEquals(List.of(3,3,3,3), p.view(1).lastCards());

        // 碰后别人摸到第四张触发自动跑，同时对其他玩家暴露跑牌牌面
        g = new GameEngine();
        p = new PaohuziRound();
        g.startNewRound("R", 1, 0, 21, 1, p);
        g.hands.set(0, new ArrayList<>(List.of(0,3,5,8,10,13,15,18)));
        g.hands.set(1, new ArrayList<>(List.of(3,5,8,9,10)));
        g.hands.set(2, new ArrayList<>(List.of(3,5,8,9,10)));
        g.hands.set(3, new ArrayList<>(List.of(3,5,8,9,10)));
        p.melds.get(0).add(new Meld(Kind.PENG, List.of(1,1,1)));
        p.pile.addFirst(1);
        p.pending.clear();
        p.pending.add(new PaohuziRound.Offer(1, List.of(new PaohuziRound.Choice("摸牌"))));
        g.turnSeat = 1;
        p.act(g, 1, p.step, 0);
        assertEquals(0, g.turnSeat);
        assertTrue(p.awaitingAuto());
        assertFalse(p.awaitingDraw());
        assertTrue(p.view(0).autoAction());
        assertTrue(p.view(0).choices().isEmpty());
        p.act(g, 0, p.step, 0);
        assertEquals("跑", p.lastAction);
        assertEquals(List.of(1,1,1,1), p.view(2).lastCards());
        assertEquals(Kind.PAO, p.melds.get(0).getFirst().kind());
    }

    @Test
    void fiveGroupsIncludingLockedKanAndPairAfterQuad() {
        var small = List.of(0,1,2, 3,4,5, 5,6,7, 10,11,12, 13,14);
        assertEquals(9, points(winningGroups(small, List.of(), 15, false)));
        var ti = new Meld(Kind.TI, List.of(9,9,9,9));
        assertEquals(12, points(winningGroups(List.of(0,1,2,3,4,5,5,6,7,10), List.of(ti), 10, true)));
        assertTrue(winningGroups(List.of(0,0,0,1,1,1,2,2,3,4,5,6,7,8), List.of(), 9, false).isEmpty());
        assertTrue(winningGroups(List.of(0,1,2,3,4,5,5,6,7,13,14,15,14,15), List.of(), 16, false).isEmpty());
    }

    @Test
    void eatingNeedsMatchingBiAndDiscard() {
        var eats = new ArrayList<PaohuziRound.Choice>();
        PaohuziRound.eatWays(List.of(1,1,0,2,8), 1, new ArrayList<>(), eats);
        assertTrue(eats.isEmpty());
        PaohuziRound.eatWays(List.of(1,1,0,2,6,9,8), 1, new ArrayList<>(), eats);
        // 一二三和二七十对调顺序仍是同一个吃比组合。
        assertEquals(1, eats.size());
        assertEquals(6, eats.getFirst().cards().size());
    }

    private GameEngine revealFive(boolean drawn, boolean otherCanHu) {
        var g = new GameEngine();
        var p = new PaohuziRound();
        g.startNewRound("P", 1, 0, 21, 1, p);
        // 下家有五五，可以碰，也能吃三四五/四五六后比五五伍。
        g.hands.set(1, new ArrayList<>(List.of(2, 3, 4, 4, 5, 14, 19)));
        g.hands.set(2, otherCanHu
                ? List.of(0,0,0,1,1,1,3,5,10,10,10,11,11,11)
                : List.of(0, 1));
        g.hands.set(3, List.of(7, 8));
        p.pending.clear();
        if (drawn) {
            g.hands.set(0, new ArrayList<>(List.of(3, 5, 8)));
            p.pile.addFirst(4);
            p.pending.add(new PaohuziRound.Offer(0, List.of(new PaohuziRound.Choice("摸牌"))));
        } else {
            g.hands.set(0, new ArrayList<>(List.of(4, 8)));
            p.pending.add(new PaohuziRound.Offer(0, List.of(new PaohuziRound.Choice("出牌", List.of(4)))));
        }
        p.act(g, 0, 0, 0);
        return g;
    }

    @Test
    void passDeclinesBothEatAndPengOnce() {
        var g = revealFive(false, false);
        var p = g.paohuzi;
        var choices = p.view(1).choices();
        assertEquals(List.of("碰", "吃", "吃", "过"), choices.stream().map(PaohuziRound.Choice::action).toList());
        assertEquals("碰", choices.get(p.autoChoice(g)).action());
        assertEquals(1, p.pending.size());
        p.act(g, 1, p.step, choices.size() - 1);
        assertTrue(p.passed.get(1).contains(4));
        assertEquals(List.of(4), p.discards.get(0));
        assertTrue(p.view(1).autoDraw());
        assertTrue(p.view(1).choices().isEmpty());
        assertEquals(0, p.view(1).source());
        assertTrue(p.melds.get(1).isEmpty());
    }

    @Test
    void drawingTheSameCardAfterPassingPengStillMakesWei() {
        var g = revealFive(false, false);
        var p = g.paohuzi;
        var choices = p.view(1).choices();
        p.act(g, 1, p.step, choices.size() - 1);
        assertTrue(p.passed.get(1).contains(4));
        p.pile.addFirst(4);
        p.act(g, 1, p.step, 0);
        assertTrue(p.awaitingAuto());
        assertEquals("偎", p.pending.getFirst().choices().getFirst().action());
        assertEquals(-2, p.view(0).face());
        p.act(g, 1, p.step, 0);
        for (int seat = 0; seat < 4; seat++) {
            var view = p.view(seat);
            assertEquals("偎", view.lastAction());
            assertEquals(List.of(4, -1, -1), view.lastCards());
            assertEquals(new Meld(Kind.WEI, view.lastCards()), view.melds().get(1).getFirst());
        }
        assertEquals(3, p.view(1).points());
    }

    @Test
    void choosingEatOrPengUsesOnlyThatMoveAndKeepsHuPriority() {
        for (int index = 0; index <= 2; index++) {
            var g = revealFive(false, true);
            var p = g.paohuzi;
            assertEquals(2, g.turnSeat);
            assertEquals("胡", p.view(2).choices().getFirst().action());
            assertTrue(p.view(1).choices().isEmpty());
            p.act(g, 2, p.step, 1);
            p.act(g, 1, p.step, index);
            assertEquals(1, g.turnSeat);
            assertEquals(index == 0 ? Kind.PENG : Kind.CHI, p.melds.get(1).getFirst().kind());
            assertEquals(index == 0 ? 1 : 2, p.melds.get(1).size());
            assertEquals(List.of(List.of(2, 3, 5, 14, 19), List.of(5, 19), List.of(2, 19)).get(index), g.hands.get(1));
            assertTrue(p.view(1).choices().stream().allMatch(c -> c.action().equals("出牌")));
        }
    }

    @Test
    void drawerCanEatBeforeNextSeatsChosenEatButNotBeforePeng() {
        for (boolean drawerPasses : List.of(false, true)) {
            var g = revealFive(true, false);
            var p = g.paohuzi;
            p.act(g, 1, p.step, 2);
            assertEquals(0, g.turnSeat);
            assertTrue(p.melds.get(1).isEmpty());
            assertEquals(7, g.hands.get(1).size());
            p.act(g, 0, p.step, drawerPasses ? 1 : 0);
            assertEquals(drawerPasses ? 1 : 0, g.turnSeat);
            assertEquals(drawerPasses ? 2 : 0, p.melds.get(1).size());
            assertEquals(drawerPasses ? 0 : 1, p.melds.get(0).size());
            if (drawerPasses) assertEquals(List.of(2, 19), g.hands.get(1));
        }
        var g = revealFive(true, false);
        g.paohuzi.act(g, 1, 1, 0);
        assertEquals(1, g.turnSeat);
        assertEquals(Kind.PENG, g.paohuzi.melds.get(1).getFirst().kind());
        assertTrue(g.paohuzi.view(0).choices().isEmpty());
    }

    @Test
    void dealerDiscardCanWinForOpponentButOnlyShooterPays() {
        GameEngine g = new GameEngine();
        var p = new PaohuziRound();
        g.startNewRound("P", 1, 0, 21, 1, p);
        var opts = p.pending.getFirst().choices();
        assertEquals("出牌", opts.getFirst().action());
        int face = opts.getFirst().cards().getFirst();
        int[] nums = java.util.stream.IntStream.range(0,20).filter(i -> i != face).limit(4).toArray();
        var hand = new ArrayList<Integer>();
        for (int n : nums) hand.addAll(List.of(n,n,n));
        hand.addAll(List.of(face,face));
        g.hands.set(1, hand);
        p.act(g, 0, 0, 0);
        assertEquals(1, g.turnSeat);
        assertEquals("胡", p.view(1).choices().getFirst().action());
        assertTrue(p.view(3).choices().isEmpty());
        assertThrows(RuleException.class, () -> p.act(g, 1, 0, 0));
        p.act(g, 1, 1, 0);
        assertEquals(1, p.winner);
        assertEquals(0, p.score.payer());
        assertEquals(0, p.score.delta()[2]);
        assertEquals(0, p.score.delta()[3]);
        assertEquals(-p.score.delta()[0], p.score.delta()[1]);
    }

    @Test
    void completeRoundsKeepEveryCard() {
        int wins = 0;
        Random random = new Random(12345);
        for (int seed = 0; seed < 300; seed++) {
            GameEngine g = new GameEngine();
            PaohuziRound p = new PaohuziRound();
            p.redBlack = seed % 2 == 0;
            g.startNewRound("P", 1, seed % 4, seed, 10, p);
            while (g.phase == GamePhase.PLAYING) {
                assertTrue(p.step < 300);
                assertEquals(g.turnSeat, p.pending.getFirst().seat());
                int index = random.nextInt(4) == 0 ? random.nextInt(p.pending.getFirst().choices().size()) : p.autoChoice(g);
                p.act(g, g.turnSeat, p.step, index);
                int[] counts = new int[20];
                for (int card : p.pile) counts[card]++;
                for (var cards : g.hands) for (int card : cards) counts[card]++;
                for (var cards : p.discards) for (int card : cards) counts[card]++;
                for (var row : p.melds) for (var meld : row) for (int card : meld.cards()) counts[card]++;
                if (p.face >= 0) counts[p.face]++;
                for (int n : counts) assertEquals(4, n);
            }
            assertEquals(0, Arrays.stream(g.settlement.perSeatDelta).sum());
            if (p.winner >= 0) {
                wins++;
                assertEquals(5, p.winning.size());
                assertTrue(p.score.huxi() >= 6);
                if (!p.redBlack) assertEquals(1, p.score.multiplier());
            }
        }
        assertTrue(wins > 0);
    }

    @Test
    void fourActivePlayersShareOneDeck() {
        for (int dealer = 0; dealer < 4; dealer++) {
            var deal = PaohuziRules.deal(dealer, 27);
            assertEquals(4, deal.hands().size());
            assertEquals(23, deal.pile().size());
            List<Integer> all = new ArrayList<>(deal.pile());
            for (int seat = 0; seat < 4; seat++) {
                var hand = deal.hands().get(seat);
                assertEquals(seat == dealer ? 15 : 14, hand.size());
                all.addAll(hand);
            }
            for (int face = 0; face < 20; face++) assertEquals(4, Collections.frequency(all, face));
            assertEquals(24, all.stream().filter(PaohuziRules::red).count());
            assertEquals(deal, PaohuziRules.deal(dealer, 27));
        }
    }
}
