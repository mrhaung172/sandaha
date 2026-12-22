package com.sandaha.common;

import com.sandaha.common.paohuzi.PaohuziRound;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * 单局三打哈规则引擎（纯状态机，无框架依赖）。
 * 所有状态变更方法在校验失败时抛 RuleException，成功时直接修改状态。
 */
public class GameEngine {
    public static final int SEATS = 4;

    public String gameId;
    public int roundNo;
    public GamePhase phase = GamePhase.BIDDING;

    // ---- 叫分 ----
    public int dealerSeat = -1;
    public int bidScore = 0;
    public int firstBidSeat = 0;
    public int currentBidder = -1;
    public int currentLowest = 0;      // 0 表示尚无人叫分
    public int lastBidderSeat = -1;
    public int[] bidActions = new int[]{-1, -1, -1, -1}; // 最近一次叫分：-1 未叫过, 0 不叫（已退出）, >0 分值
    public boolean[] passed = new boolean[]{false, false, false, false}; // 本轮叫分中已点"不叫"退出
    public int bidActedCount = 0;

    // ---- 牌局 ----
    public long seed;
    public int baseStake = 10;
    public List<List<Integer>> hands = new ArrayList<>();
    public List<Integer> bottom = new ArrayList<>();
    public List<Integer> buried = new ArrayList<>();
    public String trump; // null(未定主) / "NONE" / "SPADE" ...
    public int leaderSeat = -1;
    public int turnSeat = -1;
    public int trickNo = 0;
    public List<TrickPlay> currentTrick = new ArrayList<>();
    public List<TrickHistory> history = new ArrayList<>();
    public int xianTrickPoints = 0;
    public int zhuangTrickPoints = 0;
    public boolean firstPlayDone = false;
    public boolean surrender = false;
    public int[] trustee = new int[]{0, 0, 0, 0};
    public List<Integer> bigCalls = new ArrayList<>(); // 本轮已喊大的闲家
    public SettlementResult settlement;
    public LastTrickInfo lastTrick;
    public PaohuziRound paohuzi;

    public transient TrumpContext ctx;

    public GameEngine() {}

    public void startNewRound(String gameId, int roundNo, int firstBidSeat, long seed, int baseStake) {
        startNewRound(gameId, roundNo, firstBidSeat, seed, baseStake, null);
    }

    public void startNewRound(String gameId, int roundNo, int firstBidSeat, long seed, int baseStake, PaohuziRound paohuzi) {
        this.gameId = gameId;
        this.roundNo = roundNo;
        this.firstBidSeat = firstBidSeat;
        this.seed = seed;
        this.baseStake = baseStake;
        this.phase = GamePhase.BIDDING;
        this.dealerSeat = -1;
        this.bidScore = 0;
        this.currentBidder = firstBidSeat;
        this.currentLowest = 0;
        this.lastBidderSeat = -1;
        this.bidActions = new int[]{-1, -1, -1, -1};
        this.passed = new boolean[]{false, false, false, false};
        this.bidActedCount = 0;
        this.bottom = new ArrayList<>();
        this.buried = new ArrayList<>();
        this.trump = null;
        this.leaderSeat = -1;
        this.turnSeat = -1;
        this.trickNo = 0;
        this.currentTrick = new ArrayList<>();
        this.history = new ArrayList<>();
        this.xianTrickPoints = 0;
        this.zhuangTrickPoints = 0;
        this.firstPlayDone = false;
        this.surrender = false;
        this.trustee = new int[]{0, 0, 0, 0};
        this.bigCalls.clear();
        this.settlement = null;
        this.lastTrick = null;
        this.ctx = null;
        this.hands = new ArrayList<>();
        this.paohuzi = paohuzi;
        if (paohuzi != null) {
            phase = GamePhase.PLAYING;
            dealerSeat = firstBidSeat;
            currentBidder = -1;
            paohuzi.start(this);
            return;
        }
        for (int i = 0; i < SEATS; i++) this.hands.add(new ArrayList<>());

        List<Integer> deck = new ArrayList<>(CardPool.CARD_COUNT);
        for (int i = 0; i < CardPool.CARD_COUNT; i++) deck.add(i);
        Collections.shuffle(deck, new Random(seed));
        int idx = 0;
        for (int round = 0; round < 21; round++) {
            for (int seat = 0; seat < SEATS; seat++) hands.get(seat).add(deck.get(idx++));
        }
        for (int i = 0; i < 8; i++) bottom.add(deck.get(idx++));
    }

    public void ensureCtx() {
        if (trump == null) return;
        if (ctx != null) return;
        if ("NONE".equals(trump)) ctx = new TrumpContext(null);
        else ctx = new TrumpContext(Suit.valueOf(trump));
    }

    public int countConstantTrumps(List<Integer> hand) {
        int c = 0;
        for (int id : hand) {
            if (CardPool.isConstantTrumpRank(CardPool.card(id).rank())) c++;
        }
        return c;
    }

    public boolean isForcedBid(int seat) {
        return countConstantTrumps(hands.get(seat)) >= 7 && (currentLowest == 0 || currentLowest > 70);
    }

    public int actorSeat() {
        return switch (phase) {
            case BIDDING -> currentBidder;
            case DECLARE_TRUMP, BURY_BOTTOM -> dealerSeat;
            case PLAYING -> turnSeat;
            default -> -1;
        };
    }

    // ====================== 叫分 ======================

    public void bid(int seat, int score) {
        if (phase != GamePhase.BIDDING) throw new RuleException(20005, "当前阶段不能叫分");
        if (seat != currentBidder) throw new RuleException(30001, "不在你的回合");
        if (passed[seat]) throw new RuleException(30003, "你已点不叫，不能继续叫分");
        boolean forced = isForcedBid(seat);
        if (score == 0) {
            if (forced) throw new RuleException(30002, "持有 7 张及以上常主，必须叫到 70 分或以下");
        } else {
            if (score % 5 != 0 || score < 5 || score > 80) {
                throw new RuleException(30002, "叫分必须为 5 的倍数且在 5~80 之间");
            }
            if (currentLowest == 0) {
                if (score > 80) throw new RuleException(30002, "起叫不能高于 80 分");
            } else if (score > currentLowest - 5) {
                throw new RuleException(30002, "叫分必须比当前最低分（" + currentLowest + "）低至少 5 分");
            }
            if (forced && score > 70) {
                throw new RuleException(30002, "持有 7 张及以上常主，必须叫到 70 分或以下");
            }
        }
        if (score == 0) {
            passed[seat] = true;
            bidActions[seat] = 0;
        } else {
            bidActions[seat] = score;
            currentLowest = score;
            lastBidderSeat = seat;
        }
        // 叫到 5 分立即结束
        if (score == 5) {
            enterDeclare(seat, 5);
            return;
        }
        // 统计仍未点"不叫"的玩家；只剩一人时自动成为庄家
        int remaining = 0;
        int lastActive = -1;
        for (int s = 0; s < SEATS; s++) {
            if (!passed[s]) {
                remaining++;
                lastActive = s;
            }
        }
        if (remaining <= 1) {
            if (remaining == 1) {
                enterDeclare(lastActive, currentLowest > 0 ? currentLowest : 80);
            } else {
                enterDeclare(firstBidSeat, 80);
            }
            return;
        }
        // 来回轮流叫分：轮到下一位尚未不叫的玩家（已叫过的玩家可继续叫更低分）
        int next = (seat + 1) % SEATS;
        int guard = 0;
        while (passed[next] && guard++ < SEATS) {
            next = (next + 1) % SEATS;
        }
        currentBidder = next;
    }

    private void enterDeclare(int dealer, int bidScoreValue) {
        dealerSeat = dealer;
        bidScore = bidScoreValue;
        hands.get(dealerSeat).addAll(bottom);
        phase = GamePhase.DECLARE_TRUMP;
        currentBidder = -1;
        turnSeat = dealerSeat;
    }

    // ====================== 定主 / 扣底 / 投降 ======================

    public void declareTrump(int seat, String trump) {
        if (phase != GamePhase.DECLARE_TRUMP) throw new RuleException(20005, "当前阶段不能定主");
        if (seat != dealerSeat) throw new RuleException(30004, "只有庄家可以定主");
        if (trump == null) throw new RuleException(30004, "非法主牌");
        if ("NONE".equals(trump)) {
            this.trump = "NONE";
            this.ctx = new TrumpContext(null);
        } else {
            Suit s;
            try {
                s = Suit.valueOf(trump);
            } catch (IllegalArgumentException e) {
                throw new RuleException(30004, "非法主牌");
            }
            if (s == Suit.JOKER) throw new RuleException(30004, "非法主牌");
            this.trump = trump;
            this.ctx = new TrumpContext(s);
        }
        phase = GamePhase.BURY_BOTTOM;
        turnSeat = dealerSeat;
    }

    public void bury(int seat, List<Integer> cardIds) {
        if (phase != GamePhase.BURY_BOTTOM) throw new RuleException(20005, "当前阶段不能扣底");
        if (seat != dealerSeat) throw new RuleException(30005, "只有庄家可以扣底");
        if (cardIds == null || cardIds.size() != 8) throw new RuleException(30005, "必须扣 8 张底牌");
        List<Integer> hand = hands.get(dealerSeat);
        if (hand.size() != 29) throw new IllegalStateException("dealer hand should be 29");
        java.util.Set<Integer> seen = new java.util.HashSet<>();
        for (int id : cardIds) {
            if (!seen.add(id)) throw new RuleException(30005, "扣底牌重复");
            if (!hand.contains(id)) throw new RuleException(30005, "扣底牌不在手牌中");
        }
        hand.removeAll(new java.util.ArrayList<>(cardIds));
        buried = new ArrayList<>(cardIds);
        bottom = new ArrayList<>(cardIds);
        phase = GamePhase.PLAYING;
        leaderSeat = dealerSeat;
        turnSeat = dealerSeat;
        trickNo = 1;
        currentTrick = new ArrayList<>();
        firstPlayDone = false;
    }

    public void surrender(int seat) {
        if (paohuzi != null) throw new RuleException(30011, "跑胡子不能投降");
        if (seat != dealerSeat) throw new RuleException(30011, "只有庄家可以投降");
        boolean window = switch (phase) {
            case DECLARE_TRUMP, BURY_BOTTOM -> true;
            case PLAYING -> !firstPlayDone && currentTrick.isEmpty();
            default -> false;
        };
        if (!window) throw new RuleException(30011, "当前时机不能投降（仅收底后、首次出牌前）");
        surrender = true;
        settlement = computeSettlement(true);
        phase = GamePhase.FINISHED;
        turnSeat = -1;
        leaderSeat = -1;
    }

    public void applyTrustee(int seat, boolean auto) {
        if (seat < 0 || seat >= SEATS) return;
        trustee[seat] = auto ? 1 : 0;
    }

    // ====================== 出牌 ======================

    /** 喊大是闲家自己的判断，不校验牌力，也不改变出牌权。 */
    public boolean callBig(int seat) {
        if (phase != GamePhase.PLAYING || paohuzi != null || seat == dealerSeat
                || currentTrick.stream().noneMatch(p -> p.seat == dealerSeat)) {
            throw new RuleException(20005, "本轮庄家出牌后，闲家才能喊大");
        }
        if (bigCalls.contains(seat)) return false;
        bigCalls.add(seat);
        return true;
    }

    public PlayOutcome play(int seat, List<Integer> cardIds) {
        if (paohuzi != null) throw new RuleException(30009, "请使用跑胡子操作");
        if (phase != GamePhase.PLAYING) throw new RuleException(20005, "当前阶段不能出牌");
        if (seat != turnSeat) throw new RuleException(30001, "不在你的回合");
        if (cardIds == null || cardIds.isEmpty()) throw new RuleException(30007, "请选择要出的牌");
        ensureCtx();
        List<Integer> myHand = hands.get(seat);
        java.util.Set<Integer> seen = new java.util.HashSet<>();
        for (int id : cardIds) {
            if (id < 0 || id >= CardPool.CARD_COUNT) throw new RuleException(30006, "非法牌");
            if (!seen.add(id)) throw new RuleException(30006, "重复出牌");
            if (!myHand.contains(id)) throw new RuleException(30006, "手牌不存在");
        }
        MoveValidator.ValidatedPlay v;
        if (currentTrick.isEmpty()) {
            List<List<Integer>> others = new ArrayList<>();
            for (int s = 0; s < SEATS; s++) if (s != seat) others.add(hands.get(s));
            v = MoveValidator.validateLead(cardIds, others, ctx, true);
            leaderSeat = seat;
        } else {
            TrickPlay leadPlay = currentTrick.get(0);
            MoveValidator.LeadInfo info = new MoveValidator.LeadInfo(
                    leadPlay.pattern.group, leadPlay.cardIds.size(), leadPlay.pattern);
            v = MoveValidator.validateFollow(myHand, info, cardIds, ctx);
        }
        List<Integer> actual = new ArrayList<>(v.cardIds);
        myHand.removeAll(actual);
        TrickPlay tp = new TrickPlay(seat, actual, v.kind, v.pattern);
        currentTrick.add(tp);
        PlayOutcome out = new PlayOutcome();
        out.actualCards = actual;
        out.pattern = v.pattern;
        out.kind = v.kind;
        firstPlayDone = true;

        if (currentTrick.size() < SEATS) {
            turnSeat = (seat + 1) % SEATS;
            return out;
        }
        // 本轮结束：判定最大者
        int winnerIdx = TrickResolver.winnerIndex(currentTrick, ctx);
        TrickPlay winnerPlay = currentTrick.get(winnerIdx);
        int winnerSeat = winnerPlay.seat;
        int points = 0;
        for (TrickPlay p : currentTrick) points += CardPool.sumPoints(p.cardIds);
        boolean xianWin = winnerSeat != dealerSeat;
        if (xianWin) xianTrickPoints += points;
        else zhuangTrickPoints += points;
        boolean trumpWin = winnerPlay.kind == MoveValidator.KIND_KILL
                || (winnerPlay.pattern != null && winnerPlay.pattern.group == TrumpContext.GROUP_TRUMP);
        TrickHistory th = new TrickHistory();
        th.trickNo = trickNo;
        th.winnerSeat = winnerSeat;
        th.plays = new ArrayList<>(currentTrick);
        th.points = points;
        th.trumpWin = trumpWin;
        history.add(th);

        LastTrickInfo lti = new LastTrickInfo();
        lti.winnerSeat = winnerSeat;
        lti.winnerIsXian = xianWin;
        lti.trumpWin = trumpWin;
        lti.isThrow = winnerPlay.pattern != null && winnerPlay.pattern.isThrow;
        lti.tractorPairs = winnerPlay.pattern != null ? winnerPlay.pattern.tractorPairs : 0;
        lti.pairs = winnerPlay.pattern != null ? winnerPlay.pattern.pairs : 0;
        lti.points = points;
        lastTrick = lti;
        bigCalls.clear();

        out.trickCompleted = true;
        out.completedTrick = th;
        out.winnerSeat = winnerSeat;
        currentTrick = new ArrayList<>();

        boolean allEmpty = hands.get(0).isEmpty();
        if (allEmpty) {
            settlement = computeSettlement(false);
            phase = GamePhase.FINISHED;
            turnSeat = -1;
            leaderSeat = -1;
            out.gameFinished = true;
        } else if (isXianDaGuangLocked() || isZhuangDaGuangLocked()) {
            // 快速完结：大光已锁定，直接结束本局
            settlement = computeSettlementInternal(false, true);
            phase = GamePhase.FINISHED;
            turnSeat = -1;
            leaderSeat = -1;
            out.gameFinished = true;
        } else {
            leaderSeat = winnerSeat;
            turnSeat = winnerSeat;
            trickNo++;
        }
        return out;
    }

    /** 闲家大光已锁定：当前闲家牌分已领先庄分 70 分以上（抠底只会更多）。 */
    public boolean isXianDaGuangLocked() {
        return xianTrickPoints - bidScore >= 70;
    }

    /** 庄家大光已锁定：闲家当前得分 < 5，且余下手牌与底牌中已无任何分牌（闲家无法再得分/抠底）。 */
    public boolean isZhuangDaGuangLocked() {
        if (xianTrickPoints >= 5) return false;
        int remaining = CardPool.sumPoints(bottom);
        for (List<Integer> h : hands) remaining += CardPool.sumPoints(h);
        return remaining == 0;
    }

    public SettlementResult computeSettlement(boolean isSurrender) {
        return computeSettlementInternal(isSurrender, false);
    }

    SettlementResult computeSettlementInternal(boolean isSurrender, boolean earlyFinish) {
        SettlementResult r = new SettlementResult();
        r.baseStake = baseStake;
        r.bidScore = bidScore;
        r.surrender = isSurrender;
        r.earlyFinish = earlyFinish;
        r.dealerSeat = dealerSeat;
        Grade g;
        if (isSurrender) {
            g = bidScore >= 55 ? Grade.XIAN_DOWN_ZHUANG : Grade.XIAN_XIAO_GUANG;
            r.undercutMult = 0;
            r.bottomPoints = 0;
            r.trickPoints = 0;
            r.xianScore = 0;
            r.delta = -bidScore;
            r.bottomCards = null;
        } else if (earlyFinish) {
            int xs = xianTrickPoints;
            int d = xs - bidScore;
            if (d >= 70) g = Grade.XIAN_DA_GUANG;
            else if (d >= 40) g = Grade.XIAN_XIAO_GUANG;
            else if (d >= 0) g = Grade.XIAN_DOWN_ZHUANG;
            else if (xs < 5) g = Grade.ZHUANG_DA_GUANG;
            else if (xs <= 30) g = Grade.ZHUANG_XIAO_GUANG;
            else g = Grade.ZHUANG_PASS;
            r.undercutMult = 0;
            r.bottomPoints = 0;
            r.trickPoints = xs;
            r.xianScore = xs;
            r.delta = d;
            r.bottomCards = null;
        } else {
            int mult = 0;
            if (lastTrick != null && lastTrick.winnerIsXian && lastTrick.trumpWin) {
                if (lastTrick.isThrow) mult = 1; // 甩牌抠底固定单倍
                else if (lastTrick.tractorPairs > 0) mult = 2 * lastTrick.tractorPairs;
                else if (lastTrick.pairs > 0) mult = 2;
                else mult = 1;
            }
            int bottomPoints = 0;
            for (int id : bottom) bottomPoints += CardPool.points(id);
            int xs = xianTrickPoints + bottomPoints * mult;
            int d = xs - bidScore;
            if (d >= 70) g = Grade.XIAN_DA_GUANG;
            else if (d >= 40) g = Grade.XIAN_XIAO_GUANG;
            else if (d >= 0) g = Grade.XIAN_DOWN_ZHUANG;
            else if (xs < 5) g = Grade.ZHUANG_DA_GUANG;
            else if (xs <= 30) g = Grade.ZHUANG_XIAO_GUANG;
            else g = Grade.ZHUANG_PASS;
            r.undercutMult = mult;
            r.bottomPoints = bottomPoints;
            r.trickPoints = xianTrickPoints;
            r.xianScore = xs;
            r.delta = d;
            r.bottomCards = mult > 0 ? new ArrayList<>(bottom) : null;
        }
        r.grade = g.name();
        r.gradeLabel = g.label;
        r.xianWin = g.xianWin;
        r.dealerSeat = dealerSeat;
        int n = g.multiplier;
        int unit = baseStake;
        int[] deltas = new int[SEATS];
        for (int s = 0; s < SEATS; s++) {
            if (s == dealerSeat) deltas[s] = g.xianWin ? -3 * n * unit : 3 * n * unit;
            else deltas[s] = g.xianWin ? n * unit : -n * unit;
        }
        r.perSeatDelta = deltas;
        r.dealerStayed = !g.xianWin;
        r.nextFirstBidSeat = r.dealerStayed ? dealerSeat : (dealerSeat + 1) % SEATS;
        return r;
    }

    public int nextSeat(int seat) {
        return (seat + 1) % SEATS;
    }

    public int pointsOfCards(List<Integer> ids) {
        return CardPool.sumPoints(ids);
    }
}
