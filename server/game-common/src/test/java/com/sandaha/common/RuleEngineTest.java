package com.sandaha.common;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class RuleEngineTest {

    // ---------- helpers ----------
    private static int card(Suit s, int rank, int copy) {
        for (Card c : CardPool.all()) {
            if (c.suit() == s && c.rank() == rank && c.copy() == copy) return c.id();
        }
        throw new IllegalArgumentException("no card " + s + rank);
    }

    private static List<Integer> pair(Suit s, int rank) {
        return new ArrayList<>(List.of(card(s, rank, 0), card(s, rank, 1)));
    }

    private static List<Integer> of(int... ids) {
        List<Integer> l = new ArrayList<>();
        for (int id : ids) l.add(id);
        return l;
    }

    // ---------- 2.1 牌组 ----------
    @Test
    void deckAndDeal() {
        assertEquals(92, CardPool.all().size());
        assertEquals(92, new HashSet<>(CardPool.all().stream().map(Card::id).toList()).size());
        GameEngine g = new GameEngine();
        g.startNewRound("G1", 1, 0, 12345L, 10);
        int total = g.bottom.size();
        for (List<Integer> h : g.hands) {
            assertEquals(21, h.size());
            total += h.size();
        }
        assertEquals(92, total);
        Set<Integer> all = new HashSet<>(g.bottom);
        g.hands.forEach(all::addAll);
        assertEquals(92, all.size());
    }

    // ---------- 2.4 / 2.5 牌型 ----------
    @Test
    void patternRules() {
        TrumpContext heart = new TrumpContext(Suit.HEART);
        TrumpContext noTrump = new TrumpContext(null);

        // R01 副牌 6677 / 7788：7 是常主，跨门 → 非法
        List<Integer> h66 = pair(Suit.SPADE, 6);
        List<Integer> h77 = pair(Suit.SPADE, 17);
        List<Integer> h88 = pair(Suit.SPADE, 8);
        List<Integer> c6677 = new ArrayList<>(h66); c6677.addAll(h77);
        assertThrows(RuleException.class, () -> PatternParser.parse(c6677, heart));
        List<Integer> c7788 = new ArrayList<>(h77); c7788.addAll(h88);
        assertThrows(RuleException.class, () -> PatternParser.parse(c7788, heart));

        // R02 副牌 6688 → 拖拉机（6、8 相邻）
        List<Integer> c6688 = new ArrayList<>(h66); c6688.addAll(h88);
        Pattern p6688 = PatternParser.parse(c6688, heart);
        assertFalse(p6688.isThrow);
        assertEquals(2, p6688.tractorPairs);
        assertEquals(List.of(2), p6688.tractorLengths);

        // R03 主牌 对大王 + 对小王 → 拖拉机
        List<Integer> big = pair(Suit.JOKER, 21);
        List<Integer> small = pair(Suit.JOKER, 20);
        List<Integer> cJokers = new ArrayList<>(big); cJokers.addAll(small);
        Pattern pJ = PatternParser.parse(cJokers, heart);
        assertFalse(pJ.isThrow);
        assertEquals(2, pJ.tractorPairs);
        assertEquals(0, pJ.group);

        // R04 单张大王 + 单张小王 → 非拖拉机
        List<Integer> j2 = of(card(Suit.JOKER, 21, 0), card(Suit.JOKER, 20, 0));
        Pattern pj2 = PatternParser.parse(j2, heart);
        assertTrue(pj2.isThrow);
        assertEquals(0, pj2.tractorPairs);

        // R05 对主7 + 对副7 / 对副7 + 对主2 / 对副2 + 对主A
        List<Integer> c1 = new ArrayList<>(pair(Suit.HEART, 17)); c1.addAll(pair(Suit.SPADE, 17));
        assertEquals(2, PatternParser.parse(c1, heart).tractorPairs);
        List<Integer> c2 = new ArrayList<>(pair(Suit.SPADE, 17)); c2.addAll(pair(Suit.HEART, 15));
        assertEquals(2, PatternParser.parse(c2, heart).tractorPairs);
        List<Integer> c3 = new ArrayList<>(pair(Suit.SPADE, 15)); c3.addAll(pair(Suit.HEART, 14));
        assertEquals(2, PatternParser.parse(c3, heart).tractorPairs);

        // R06 无主 7777 / 2222 非拖拉机
        List<Integer> s7a = pair(Suit.SPADE, 17);
        List<Integer> s7b = pair(Suit.HEART, 17);
        List<Integer> four7 = new ArrayList<>(s7a); four7.addAll(s7b);
        Pattern p7777 = PatternParser.parse(four7, noTrump);
        assertEquals(0, p7777.tractorPairs);
        assertTrue(p7777.isThrow);
        List<Integer> four2 = new ArrayList<>(pair(Suit.SPADE, 15)); four2.addAll(pair(Suit.CLUB, 15));
        assertEquals(0, PatternParser.parse(four2, noTrump).tractorPairs);

        // R07 无主 对小王 + 对7；对7 + 对2
        List<Integer> c4 = new ArrayList<>(small); c4.addAll(s7a);
        Pattern p4 = PatternParser.parse(c4, noTrump);
        assertFalse(p4.isThrow);
        assertEquals(2, p4.tractorPairs);
        List<Integer> c5 = new ArrayList<>(s7a); c5.addAll(pair(Suit.SPADE, 15));
        assertEquals(2, PatternParser.parse(c5, noTrump).tractorPairs);
    }

    // ---------- 2.6 跟牌 ----------
    @Test
    void followPair() {
        TrumpContext heart = new TrumpContext(Suit.HEART);
        List<Integer> leadCards = pair(Suit.SPADE, 5);
        MoveValidator.LeadInfo lead = new MoveValidator.LeadInfo(1, 2, PatternParser.parse(leadCards, heart));
        // 手牌有黑桃对子 + 单张，出两张单张非法
        List<Integer> hand = new ArrayList<>();
        hand.addAll(pair(Suit.SPADE, 8));
        hand.add(card(Suit.SPADE, 9, 0));
        hand.add(card(Suit.SPADE, 10, 0));
        List<Integer> twoSingles = of(card(Suit.SPADE, 9, 0), card(Suit.SPADE, 10, 0));
        RuleException ex = assertThrows(RuleException.class,
                () -> MoveValidator.validateFollow(hand, lead, twoSingles, heart));
        assertEquals(30009, ex.getCode());
        // 出对子合法
        MoveValidator.ValidatedPlay ok = MoveValidator.validateFollow(hand, lead, pair(Suit.SPADE, 8), heart);
        assertEquals(MoveValidator.KIND_SAME, ok.kind);
        // 生成候选全部合法
        List<List<Integer>> moves = MoveValidator.generateFollowMoves(hand, lead, heart, 50);
        assertFalse(moves.isEmpty());
        for (List<Integer> mv : moves) assertDoesNotThrow(() -> MoveValidator.validateFollow(hand, lead, mv, heart));
    }

    @Test
    void followTractorAndDegrade() {
        TrumpContext heart = new TrumpContext(Suit.HEART);
        // 首家 8、9 两连对（副牌相邻）
        List<Integer> leadCards = new ArrayList<>();
        leadCards.addAll(pair(Suit.CLUB, 8));
        leadCards.addAll(pair(Suit.CLUB, 9));
        MoveValidator.LeadInfo lead = new MoveValidator.LeadInfo(3, 4, PatternParser.parse(leadCards, heart));

        // 跟家有 10、J 两连对
        List<Integer> hand = new ArrayList<>();
        hand.addAll(pair(Suit.CLUB, 10));
        hand.addAll(pair(Suit.CLUB, 11));
        List<Integer> fourSingles = of(card(Suit.CLUB, 10, 0), card(Suit.CLUB, 10, 1), card(Suit.CLUB, 11, 0), card(Suit.CLUB, 11, 1));
        // 正确出两连对
        MoveValidator.ValidatedPlay ok = MoveValidator.validateFollow(hand, lead, fourSingles, heart);
        assertEquals(MoveValidator.KIND_SAME, ok.kind);
        assertFalse(ok.pattern.isThrow);

        // 跟家只有一对 + 两张单牌：最多对子+单张，拆对子出4单非法
        List<Integer> hand2 = new ArrayList<>();
        hand2.addAll(pair(Suit.CLUB, 10));
        hand2.add(card(Suit.CLUB, 12, 0));
        hand2.add(card(Suit.CLUB, 13, 0));
        List<Integer> pairPlusSingles = of(card(Suit.CLUB, 10, 0), card(Suit.CLUB, 10, 1), card(Suit.CLUB, 12, 0), card(Suit.CLUB, 13, 0));
        assertDoesNotThrow(() -> MoveValidator.validateFollow(hand2, lead, pairPlusSingles, heart));
        List<Integer> zeroPairs = of(card(Suit.CLUB, 10, 0), card(Suit.CLUB, 12, 0), card(Suit.CLUB, 13, 0), card(Suit.CLUB, 10, 1)); // same as pairPlusSingles
        // 构造4张互不成对：再加牌
        hand2.add(card(Suit.CLUB, 14, 0));
        hand2.add(card(Suit.CLUB, 5, 0));
        List<Integer> fourNoPair = of(card(Suit.CLUB, 10, 0), card(Suit.CLUB, 12, 0), card(Suit.CLUB, 13, 0), card(Suit.CLUB, 14, 0));
        assertThrows(RuleException.class, () -> MoveValidator.validateFollow(hand2, lead, fourNoPair, heart));
    }

    @Test
    void followHintIncludesAllLegalFillers() {
        TrumpContext ctx = new TrumpContext(Suit.SPADE);
        List<Integer> tractor = pair(Suit.SPADE, 5);
        tractor.addAll(pair(Suit.SPADE, 6));
        tractor.addAll(pair(Suit.SPADE, 8));
        var lead = MoveValidator.leadInfo(tractor, ctx);
        // 剩下的主牌每种拿一张，无对，选 6 张有 8008 种跟法。
        var singles = CardPool.all().stream().filter(c -> c.copy() == 0 && ctx.isTrump(c.id()))
                .map(Card::id).filter(id -> !tractor.contains(id)).toList();
        var hand = new ArrayList<>(singles);
        hand.add(card(Suit.HEART, 5, 0));
        var hint = MoveValidator.selectableFollow(hand, lead, ctx);
        assertEquals(new HashSet<>(singles), new HashSet<>(hint.selectable()));
    }

    @Test
    void killAndDiscardRules() {
        TrumpContext heart = new TrumpContext(Suit.HEART);
        // 首家出黑桃 5 对
        MoveValidator.LeadInfo lead = new MoveValidator.LeadInfo(1, 2, PatternParser.parse(pair(Suit.SPADE, 5), heart));
        // R12 跟家无黑桃，出主牌对 → 合法毙
        List<Integer> hand = new ArrayList<>();
        hand.addAll(pair(Suit.HEART, 8));
        hand.add(card(Suit.HEART, 9, 0));
        MoveValidator.ValidatedPlay kill = MoveValidator.validateFollow(hand, lead, pair(Suit.HEART, 8), heart);
        assertEquals(MoveValidator.KIND_KILL, kill.kind);
        // R11 出两张不同等级主牌单张 → 垫牌，不赢
        List<Integer> twoTrumpSingles = of(card(Suit.HEART, 8, 0), card(Suit.HEART, 9, 0));
        MoveValidator.ValidatedPlay disc = MoveValidator.validateFollow(hand, lead, twoTrumpSingles, heart);
        assertEquals(MoveValidator.KIND_DISCARD, disc.kind);
        // 垫副牌 → 垫牌
        List<Integer> hand2 = new ArrayList<>();
        hand2.addAll(pair(Suit.HEART, 8));
        hand2.add(card(Suit.CLUB, 5, 0));
        hand2.add(card(Suit.CLUB, 6, 0));
        MoveValidator.ValidatedPlay sideDisc = MoveValidator.validateFollow(hand2, lead, of(card(Suit.CLUB, 5, 0), card(Suit.CLUB, 6, 0)), heart);
        assertEquals(MoveValidator.KIND_DISCARD, sideDisc.kind);
        // R14 跟家有 1 张黑桃 + 主牌补齐 → 混合垫牌，不构成毙
        List<Integer> hand3 = new ArrayList<>();
        hand3.add(card(Suit.SPADE, 9, 0));
        hand3.add(card(Suit.HEART, 5, 0));
        hand3.add(card(Suit.HEART, 6, 0));
        MoveValidator.ValidatedPlay mixed = MoveValidator.validateFollow(hand3, lead,
                of(card(Suit.SPADE, 9, 0), card(Suit.HEART, 5, 0)), heart);
        assertEquals(MoveValidator.KIND_MIXED, mixed.kind);
        // 选择主牌单张时漏出首门牌 → 非法
        assertThrows(RuleException.class, () -> MoveValidator.validateFollow(hand3, lead,
                of(card(Suit.HEART, 5, 0), card(Suit.HEART, 6, 0)), heart));
    }

    @Test
    void throwMustBeMaxOrTheWholePlayIsRejected() {
        TrumpContext spade = new TrumpContext(Suit.SPADE);
        // 主牌 AAK（主 A 两张 + 主 K 一张）满足最大性时合法
        List<Integer> throwCards = new ArrayList<>();
        throwCards.addAll(pair(Suit.SPADE, 14));
        throwCards.add(card(Suit.SPADE, 13, 0));
        Pattern p = PatternParser.parse(throwCards, spade);
        assertTrue(p.isThrow);
        assertEquals(1, p.pairs);
        assertEquals(1, p.singles);
        // 其他家只有小牌 → 甩牌成功
        List<List<Integer>> othersLow = List.of(of(card(Suit.SPADE, 5, 0)), of(card(Suit.HEART, 5, 0)), of(card(Suit.SPADE, 6, 0)));
        MoveValidator.ValidatedPlay ok = MoveValidator.validateLead(throwCards, othersLow, spade, true);
        assertEquals(throwCards, ok.cardIds);
        // 大王能管住单张主 K，整手拒绝。
        List<List<Integer>> othersHigh = List.of(of(card(Suit.JOKER, 21, 0)), of(card(Suit.HEART, 5, 0)), of(card(Suit.SPADE, 6, 0)));
        var fail = assertThrows(RuleException.class, () -> MoveValidator.validateLead(throwCards, othersHigh, spade, true));
        assertEquals(30010, fail.getCode());
        // 仅主牌可甩：副牌组合甩牌被拒（主牌为黑桃时，梅花 AAK 为副牌甩牌）
        List<Integer> sideThrow = new ArrayList<>(pair(Suit.CLUB, 14));
        sideThrow.add(card(Suit.CLUB, 13, 0));
        assertThrows(RuleException.class, () -> MoveValidator.validateLead(sideThrow, othersLow, spade, true));
    }

    @Test
    void failedThrowDoesNotPlayAnySubsetOrAdvanceTheTurn() {
        TrumpContext ctx = new TrumpContext(Suit.SPADE);
        int big = card(Suit.JOKER, 21, 0);
        List<Integer> cards = pair(Suit.SPADE, 8);
        cards.add(big);
        var g = new GameEngine();
        g.phase = GamePhase.PLAYING;
        g.ctx = ctx;
        g.trump = "SPADE";
        g.dealerSeat = g.leaderSeat = g.turnSeat = 0;
        g.trickNo = 1;
        g.hands = List.of(new ArrayList<>(cards), pair(Suit.SPADE, 9), of(1), of(2));
        assertThrows(RuleException.class, () -> g.play(0, cards));
        assertEquals(cards, g.hands.getFirst());
        assertTrue(g.currentTrick.isEmpty());
        assertTrue(g.history.isEmpty());
        assertFalse(g.firstPlayDone);
        assertEquals(0, g.turnSeat);
        assertEquals(1, g.trickNo);
        assertEquals(of(big), g.play(0, of(big)).actualCards);

        List<Integer> tractor = pair(Suit.SPADE, 5);
        tractor.addAll(pair(Suit.SPADE, 6));
        List<Integer> higher = pair(Suit.SPADE, 8);
        higher.addAll(pair(Suit.SPADE, 9));
        var combination = new ArrayList<>(tractor);
        combination.add(big);
        assertThrows(RuleException.class, () -> MoveValidator.validateLead(combination, List.of(higher), ctx, true));
        assertEquals(combination, MoveValidator.validateLead(combination,
                List.of(pair(Suit.SPADE, 8), pair(Suit.SPADE, 9)), ctx, true).cardIds);
    }

    @Test
    void successfulTrumpThrowCannotLoseToLowerPair() {
        TrumpContext ctx = new TrumpContext(Suit.SPADE);
        List<Integer> jokers = of(card(Suit.JOKER, 21, 0), card(Suit.JOKER, 20, 0));
        List<Integer> low = pair(Suit.SPADE, 5);
        var lead = MoveValidator.validateLead(jokers, List.of(low), ctx, true);
        assertEquals(jokers, lead.cardIds);
        var follow = MoveValidator.validateFollow(low, MoveValidator.leadInfo(jokers, ctx), low, ctx);
        assertEquals(0, TrickResolver.winnerIndex(List.of(
                new TrickPlay(0, jokers, lead.kind, lead.pattern),
                new TrickPlay(1, low, follow.kind, follow.pattern)), ctx));
    }

    @Test
    void twoShortTractorsCannotBeatOneLongTractor() {
        TrumpContext ctx = new TrumpContext(Suit.HEART);
        List<Integer> lead = new ArrayList<>(), follow = new ArrayList<>();
        for (int rank : new int[]{5, 6, 8, 9}) lead.addAll(pair(Suit.SPADE, rank));
        for (int rank : new int[]{10, 11, 13, 14}) follow.addAll(pair(Suit.SPADE, rank));
        var info = MoveValidator.leadInfo(lead, ctx);
        var result = MoveValidator.validateFollow(follow, info, follow, ctx);
        assertEquals(0, TrickResolver.winnerIndex(List.of(
                new TrickPlay(0, lead, MoveValidator.KIND_SAME, info.pattern),
                new TrickPlay(1, follow, result.kind, result.pattern)), ctx));
    }

    // ---------- 2.2 叫分 ----------
    private static GameEngine newEngineNoForced(int firstSeat, String id) {
        for (long seed = 1; seed < 10000; seed++) {
            GameEngine g = new GameEngine();
            g.startNewRound(id, 1, firstSeat, seed, 10);
            boolean forced = false;
            for (int s = 0; s < 4; s++) if (g.isForcedBid(s)) { forced = true; break; }
            if (!forced) return g;
        }
        throw new IllegalStateException("no seed found without forced bid");
    }

    @Test
    void biddingRules() {
        GameEngine g = newEngineNoForced(0, "G1");
        // 首个叫到 5 分立即结束
        g.bid(0, 5);
        assertEquals(GamePhase.DECLARE_TRUMP, g.phase);
        assertEquals(0, g.dealerSeat);
        assertEquals(5, g.bidScore);
        assertEquals(29, g.hands.get(0).size());

        // 其他三家不叫 → 最后未点不叫者做庄 80
        GameEngine g2 = newEngineNoForced(2, "G2");
        g2.bid(2, 0);
        g2.bid(3, 0);
        g2.bid(0, 0);
        assertEquals(GamePhase.DECLARE_TRUMP, g2.phase);
        assertEquals(1, g2.dealerSeat);
        assertEquals(80, g2.bidScore);
        assertEquals(29, g2.hands.get(1).size());

        // 来回叫分：已叫过但未点不叫的玩家，轮回到自己时可继续叫更低分
        GameEngine gcy = newEngineNoForced(0, "GCY");
        gcy.bid(0, 80);
        gcy.bid(1, 75);
        gcy.bid(2, 0);
        gcy.bid(3, 0);
        assertEquals(GamePhase.BIDDING, gcy.phase);
        assertEquals(0, gcy.currentBidder);
        assertEquals(75, gcy.currentLowest);
        gcy.bid(0, 70);
        assertEquals(1, gcy.currentBidder);
        assertEquals(70, gcy.currentLowest);
        gcy.bid(1, 0);
        assertEquals(GamePhase.DECLARE_TRUMP, gcy.phase);
        assertEquals(0, gcy.dealerSeat);
        assertEquals(70, gcy.bidScore);
        assertEquals(29, gcy.hands.get(0).size());

        // 已点不叫的玩家被跳过，不再获得叫分权
        GameEngine gpass = newEngineNoForced(0, "GP");
        gpass.bid(0, 0);
        gpass.bid(1, 80);
        gpass.bid(2, 0);
        assertEquals(3, gpass.currentBidder);
        gpass.bid(3, 0);
        assertEquals(GamePhase.DECLARE_TRUMP, gpass.phase);
        assertEquals(1, gpass.dealerSeat);
        assertEquals(80, gpass.bidScore);

        // 非法叫分：步长/不够低
        GameEngine g3 = newEngineNoForced(0, "G3");
        g3.bid(0, 75);
        assertThrows(RuleException.class, () -> g3.bid(1, 75));
        assertThrows(RuleException.class, () -> g3.bid(1, 72));
        g3.bid(1, 70);
        assertEquals(2, g3.currentBidder);
        assertEquals(70, g3.currentLowest);

        // 持 7 张常主强制叫分
        GameEngine g4 = new GameEngine();
        g4.startNewRound("G4", 1, 0, 10L, 10);
        List<Integer> hand = new ArrayList<>();
        hand.addAll(pair(Suit.JOKER, 21));
        hand.addAll(pair(Suit.JOKER, 20));
        hand.addAll(pair(Suit.SPADE, 17));
        hand.addAll(pair(Suit.CLUB, 17));
        hand.addAll(pair(Suit.SPADE, 15));
        while (hand.size() < 21) hand.add(card(Suit.SPADE, 5, 0));
        g4.hands.set(0, hand);
        assertTrue(g4.isForcedBid(0));
        RuleException ex1 = assertThrows(RuleException.class, () -> g4.bid(0, 0));
        assertEquals(30002, ex1.getCode());
        RuleException ex2 = assertThrows(RuleException.class, () -> g4.bid(0, 75));
        assertEquals(30002, ex2.getCode());
        g4.bid(0, 70);
        assertEquals(70, g4.currentLowest);

        // 已有人叫 75，7 常主者必须叫 ≤70
        GameEngine g5 = new GameEngine();
        g5.startNewRound("G5", 1, 0, 11L, 10);
        g5.hands.set(1, hand);
        g5.currentLowest = 75;
        g5.lastBidderSeat = 0;
        g5.bidActions[0] = 75;
        g5.bidActedCount = 1;
        g5.currentBidder = 1;
        assertTrue(g5.isForcedBid(1));
        assertThrows(RuleException.class, () -> g5.bid(1, 0));
        assertThrows(RuleException.class, () -> g5.bid(1, 72));
        g5.bid(1, 70);
        assertEquals(70, g5.currentLowest);
    }

    // ---------- 2.8 结算 ----------
    private static GameEngine settlementEngine(int bidScore, int xianTrickPoints, List<Integer> bottom, LastTrickInfo lti) {
        GameEngine g = new GameEngine();
        g.dealerSeat = 0;
        g.bidScore = bidScore;
        g.baseStake = 10;
        g.xianTrickPoints = xianTrickPoints;
        g.bottom = new ArrayList<>(bottom);
        g.lastTrick = lti;
        return g;
    }

    private static LastTrickInfo lti(boolean xianWin, boolean trumpWin, boolean isThrow, int tractorPairs, int pairs) {
        LastTrickInfo l = new LastTrickInfo();
        l.winnerIsXian = xianWin;
        l.trumpWin = trumpWin;
        l.isThrow = isThrow;
        l.tractorPairs = tractorPairs;
        l.pairs = pairs;
        return l;
    }

    @Test
    void settlementGradesAndUndercut() {
        List<Integer> bottom20 = of(card(Suit.SPADE, 10, 0), card(Suit.HEART, 13, 0)); // 20 分

        // R15 末轮主牌单张 → ×1
        SettlementResult r = settlementEngine(60, 40, bottom20, lti(true, true, false, 0, 0)).computeSettlement(false);
        assertEquals(1, r.undercutMult);
        assertEquals(60, r.xianScore);
        assertEquals("XIAN_DOWN_ZHUANG", r.grade); // 差值 0
        assertEquals(10, r.perSeatDelta[1]);
        assertEquals(-30, r.perSeatDelta[0]);

        // R16 末轮主牌拖拉机 → ×4
        r = settlementEngine(60, 40, bottom20, lti(true, true, false, 2, 0)).computeSettlement(false);
        assertEquals(4, r.undercutMult);
        assertEquals(120, r.xianScore);
        assertEquals("XIAN_XIAO_GUANG", r.grade);
        assertEquals(20, r.perSeatDelta[1]);
        assertEquals(-60, r.perSeatDelta[0]);

        // R16a 甩牌抠底固定 ×1（即使含对子/拖拉机）
        r = settlementEngine(60, 40, bottom20, lti(true, true, true, 3, 2)).computeSettlement(false);
        assertEquals(1, r.undercutMult);
        assertEquals(60, r.xianScore);

        // 主牌对子 → ×2
        r = settlementEngine(60, 40, bottom20, lti(true, true, false, 0, 1)).computeSettlement(false);
        assertEquals(2, r.undercutMult);
        assertEquals(80, r.xianScore);
        assertEquals("XIAN_DOWN_ZHUANG", r.grade); // delta 20

        // R17 末轮副牌最大 → 不抠底
        r = settlementEngine(60, 40, bottom20, lti(true, false, false, 0, 1)).computeSettlement(false);
        assertEquals(0, r.undercutMult);
        assertEquals(40, r.xianScore);
        assertNull(r.bottomCards);

        // R22 差值边界 70/40/0
        assertEquals("XIAN_DA_GUANG", settlementEngine(60, 130, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);
        assertEquals("XIAN_XIAO_GUANG", settlementEngine(60, 100, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);
        assertEquals("XIAN_DOWN_ZHUANG", settlementEngine(60, 60, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);

        // R23 庄家赢档：闲家得分 4/5/30/31
        assertEquals("ZHUANG_DA_GUANG", settlementEngine(60, 4, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);
        assertEquals("ZHUANG_XIAO_GUANG", settlementEngine(60, 5, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);
        assertEquals("ZHUANG_XIAO_GUANG", settlementEngine(60, 30, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);
        assertEquals("ZHUANG_PASS", settlementEngine(60, 31, List.of(), lti(false, false, false, 0, 0)).computeSettlement(false).grade);

        // R24 零和
        for (int xs : new int[]{0, 4, 30, 31, 59, 60, 100, 130}) {
            SettlementResult rr = settlementEngine(60, xs, bottom20, lti(true, true, false, 2, 0)).computeSettlement(false);
            int sum = Arrays.stream(rr.perSeatDelta).sum();
            assertEquals(0, sum, "zero sum for xianScore " + rr.xianScore);
        }

        // R25 投降
        SettlementResult s55 = settlementEngine(55, 50, bottom20, lti(true, true, false, 2, 0)).computeSettlement(true);
        assertEquals("XIAN_DOWN_ZHUANG", s55.grade);
        assertEquals(10, s55.perSeatDelta[1]);
        assertEquals(-30, s55.perSeatDelta[0]);
        SettlementResult s50 = settlementEngine(50, 50, bottom20, lti(true, true, false, 2, 0)).computeSettlement(true);
        assertEquals("XIAN_XIAO_GUANG", s50.grade);
        assertEquals(20, s50.perSeatDelta[1]);
        assertEquals(-60, s50.perSeatDelta[0]);
    }

    // ---------- 整局随机自对弈 ----------
    @Test
    void fullGameAutoPlay() {
        for (long seed = 1; seed <= 40; seed++) {
            playRandomGame(seed);
        }
    }

    private void playRandomGame(long seed) {
        Random rnd = new Random(seed * 31 + 7);
        GameEngine g = new GameEngine();
        g.startNewRound("G" + seed, 1, (int) (seed % 4), seed, 10);
        // 叫分：用合法随机策略
        while (g.phase == GamePhase.BIDDING) {
            int seat = g.currentBidder;
            int choice;
            if (rnd.nextBoolean()) choice = 0;
            else {
                if (g.currentLowest == 0) choice = 80;
                else if (g.currentLowest - 5 >= 5) choice = g.currentLowest - 5;
                else choice = 0;
            }
            if (g.isForcedBid(seat)) {
                int maxAllowed = g.currentLowest == 0 ? 70 : Math.min(70, g.currentLowest - 5);
                choice = Math.max(5, maxAllowed);
            }
            g.bid(seat, choice);
        }
        assertEquals(GamePhase.DECLARE_TRUMP, g.phase);
        String[] trumps = {"SPADE", "HEART", "CLUB", "DIAMOND", "NONE"};
        g.declareTrump(g.dealerSeat, trumps[(int) (seed % trumps.length)]);
        // 扣底：优先非主牌低牌
        g.ensureCtx();
        List<Integer> hand = new ArrayList<>(g.hands.get(g.dealerSeat));
        hand.sort((a, b) -> {
            int sa = (g.ctx.isTrump(a) ? 10000 : 0) + (CardPool.isPointCard(a) ? 1000 : 0) + g.ctx.weight(a);
            int sb = (g.ctx.isTrump(b) ? 10000 : 0) + (CardPool.isPointCard(b) ? 1000 : 0) + g.ctx.weight(b);
            return Integer.compare(sa, sb);
        });
        List<Integer> buried = new ArrayList<>(hand.subList(0, 8));
        g.bury(g.dealerSeat, buried);
        assertEquals(GamePhase.PLAYING, g.phase);
        while (g.phase == GamePhase.PLAYING) {
            int seat = g.turnSeat;
            List<Integer> myHand = g.hands.get(seat);
            List<Integer> move;
            if (g.currentTrick.isEmpty()) {
                List<List<Integer>> leads = MoveValidator.generateLeadCandidates(myHand, g.ctx, 200);
                assertFalse(leads.isEmpty());
                move = leads.get(rnd.nextInt(leads.size()));
            } else {
                TrickPlay leadPlay = g.currentTrick.get(0);
                MoveValidator.LeadInfo info = new MoveValidator.LeadInfo(
                        leadPlay.pattern.group, leadPlay.cardIds.size(), leadPlay.pattern);
                List<List<Integer>> follows = MoveValidator.generateFollowMoves(myHand, info, g.ctx, 200);
                assertFalse(follows.isEmpty(), "no follow moves at trick " + g.trickNo + " seat " + seat);
                move = follows.get(rnd.nextInt(follows.size()));
            }
            PlayOutcome out = g.play(seat, move);
            assertNotNull(out.actualCards);
        }
        assertEquals(GamePhase.FINISHED, g.phase);
        assertNotNull(g.settlement);
        int sum = Arrays.stream(g.settlement.perSeatDelta).sum();
        assertEquals(0, sum);
        if (g.settlement.earlyFinish) {
            assertTrue(g.settlement.grade.equals("XIAN_DA_GUANG") || g.settlement.grade.equals("ZHUANG_DA_GUANG"));
        } else {
            for (List<Integer> h : g.hands) assertTrue(h.isEmpty());
        }
    }

    // ---------- 大光提前完结 ----------
    @Test
    void earlyFinishRules() {
        GameEngine g = new GameEngine();
        g.startNewRound("GE1", 1, 0, 123L, 10);
        g.dealerSeat = 0;
        g.bidScore = 30;
        g.xianTrickPoints = 100;
        assertTrue(g.isXianDaGuangLocked());
        SettlementResult r = g.computeSettlementInternal(false, true);
        assertTrue(r.earlyFinish);
        assertEquals("XIAN_DA_GUANG", r.grade);
        assertEquals(0, r.undercutMult);
        assertEquals(100, r.xianScore);
        g.xianTrickPoints = 95;
        assertFalse(g.isXianDaGuangLocked());

        GameEngine g2 = new GameEngine();
        g2.startNewRound("GE2", 1, 0, 456L, 10);
        g2.dealerSeat = 0;
        g2.bidScore = 60;
        g2.xianTrickPoints = 0;
        for (List<Integer> h : g2.hands) h.removeIf(id -> CardPool.points(id) > 0);
        g2.bottom.removeIf(id -> CardPool.points(id) > 0);
        int nonPoint = CardPool.all().stream().filter(c -> CardPool.points(c.id()) == 0).findFirst().get().id();
        int pointCard = CardPool.all().stream().filter(c -> CardPool.points(c.id()) > 0).findFirst().get().id();
        g2.hands.get(1).add(nonPoint);
        assertTrue(g2.isZhuangDaGuangLocked());
        SettlementResult r2 = g2.computeSettlementInternal(false, true);
        assertTrue(r2.earlyFinish);
        assertEquals("ZHUANG_DA_GUANG", r2.grade);
        assertEquals(0, r2.xianScore);
        g2.hands.get(1).add(pointCard);
        assertFalse(g2.isZhuangDaGuangLocked());

        // 出牌流程中触发提前完结：闲家赢一轮后牌分差达到 70，剩余手牌未打完即结束
        GameEngine g3 = new GameEngine();
        g3.startNewRound("GE3", 1, 0, 789L, 10);
        g3.phase = GamePhase.PLAYING;
        g3.dealerSeat = 0;
        g3.bidScore = 5;
        g3.trump = "SPADE";
        g3.ctx = new TrumpContext(Suit.SPADE);
        g3.bottom = new ArrayList<>();
        g3.xianTrickPoints = 80;
        g3.leaderSeat = 0;
        g3.turnSeat = 0;
        g3.trickNo = 1;
        g3.firstPlayDone = false;
        g3.currentTrick = new ArrayList<>();
        g3.history = new ArrayList<>();
        g3.hands = new ArrayList<>(List.of(
                new ArrayList<>(List.of(card(Suit.CLUB, 5, 0), card(Suit.CLUB, 6, 0))),
                new ArrayList<>(List.of(card(Suit.CLUB, 10, 0), card(Suit.CLUB, 8, 0))),
                new ArrayList<>(List.of(card(Suit.CLUB, 6, 1), card(Suit.CLUB, 9, 0))),
                new ArrayList<>(List.of(card(Suit.CLUB, 8, 1), card(Suit.CLUB, 9, 1)))
        ));
        g3.play(0, List.of(card(Suit.CLUB, 5, 0)));
        g3.play(1, List.of(card(Suit.CLUB, 10, 0)));
        g3.play(2, List.of(card(Suit.CLUB, 9, 0)));
        PlayOutcome last = g3.play(3, List.of(card(Suit.CLUB, 9, 1)));
        assertTrue(last.gameFinished);
        assertEquals(GamePhase.FINISHED, g3.phase);
        assertNotNull(g3.settlement);
        assertTrue(g3.settlement.earlyFinish);
        assertEquals("XIAN_DA_GUANG", g3.settlement.grade);
        assertEquals(0, g3.settlement.undercutMult);
        assertEquals(95, g3.settlement.xianScore);
        assertFalse(g3.hands.get(0).isEmpty()); // 余牌未打完
    }

    // ---------- 对子必须是同花色同点数两张（不同花色的 7/2 不能成对） ----------
    @Test
    void pairRequiresSameSuitEvenForConstantTrumps() {
        TrumpContext spade = new TrumpContext(Suit.SPADE);
        // 两张不同颜色的 7 同为副7等级，但不是对子
        int h7 = card(Suit.HEART, 17, 0);
        int c7 = card(Suit.CLUB, 17, 0);
        Pattern mixed = PatternParser.parse(of(h7, c7), spade);
        assertEquals(0, mixed.pairs);
        assertEquals(0, mixed.tractorPairs);
        assertEquals(2, mixed.singles);
        assertEquals(0, mixed.totalPairs());
        // 同花色两张 7 才是对子（副7对）
        Pattern sameSuit = PatternParser.parse(pair(Suit.HEART, 17), spade);
        assertEquals(1, sameSuit.pairs);
        assertEquals(0, sameSuit.singles);
        // 主8对 vs 两张不同花色副7：主8对更大
        Pattern pair8 = PatternParser.parse(pair(Suit.SPADE, 8), spade);
        assertEquals(1, pair8.pairs);
        assertEquals(0, pair8.tractorPairs);
        assertTrue(Pattern.compareStrength(pair8, mixed) > 0);
        // 同花色副7对 > 主8对
        assertTrue(Pattern.compareStrength(sameSuit, pair8) > 0);
        // 跟主8对：手牌只有两张不同花色 7（无对子）可降级出两张单牌，但赢不了主8对
        MoveValidator.LeadInfo lead = new MoveValidator.LeadInfo(0, 2, pair8);
        List<Integer> hand = of(h7, c7, card(Suit.SPADE, 5, 0));
        MoveValidator.ValidatedPlay v = MoveValidator.validateFollow(hand, lead, of(h7, c7), spade);
        assertEquals(MoveValidator.KIND_SAME, v.kind);
        assertTrue(Pattern.compareStrength(v.pattern, pair8) < 0);
        // 手牌中有同花色副7对时，必须出对子；出两张不同花色 7 非法
        List<Integer> hand2 = new ArrayList<>(of(h7, c7));
        hand2.addAll(pair(Suit.DIAMOND, 17));
        assertThrows(RuleException.class, () -> MoveValidator.validateFollow(hand2, lead, of(h7, c7), spade));
        MoveValidator.ValidatedPlay ok = MoveValidator.validateFollow(hand2, lead, pair(Suit.DIAMOND, 17), spade);
        assertTrue(Pattern.compareStrength(ok.pattern, pair8) > 0);
    }
}
