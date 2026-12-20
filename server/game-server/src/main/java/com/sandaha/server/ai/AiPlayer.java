package com.sandaha.server.ai;

import com.sandaha.common.CardPool;
import com.sandaha.common.GameEngine;
import com.sandaha.common.GamePhase;
import com.sandaha.common.MoveValidator;
import com.sandaha.common.Pattern;
import com.sandaha.common.PatternParser;
import com.sandaha.common.Suit;
import com.sandaha.common.TrumpContext;
import com.sandaha.common.TrickPlay;
import com.sandaha.common.TrickResolver;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** L1 规则启发式 AI：叫分、定主、扣底、出牌、托管。 */
public final class AiPlayer {
    private AiPlayer() {}

    // ====================== 叫分 ======================
    public static int chooseBid(GameEngine g, int seat) {
        List<Integer> hand = g.hands.get(seat);
        int constTrumps = g.countConstantTrumps(hand);
        int bestTrumpCount = constTrumps;
        int bestPairs = 0;
        for (Suit s : new Suit[]{Suit.SPADE, Suit.HEART, Suit.CLUB, Suit.DIAMOND}) {
            TrumpContext ctx = new TrumpContext(s);
            int tc = 0;
            Map<Integer, Integer> pairCount = new HashMap<>();
            for (int id : hand) {
                if (ctx.isTrump(id)) {
                    tc++;
                    pairCount.merge(ctx.pairKey(id), 1, Integer::sum);
                }
            }
            int pairs = 0;
            for (int c : pairCount.values()) pairs += c / 2;
            if (tc > bestTrumpCount || (tc == bestTrumpCount && pairs > bestPairs)) {
                bestTrumpCount = tc;
                bestPairs = pairs;
            }
        }
        int high = 0;
        for (int id : hand) {
            var c = CardPool.card(id);
            if (c.rank() >= 14 && !CardPool.isConstantTrumpRank(c.rank())) high++;
            if (c.rank() == 20 || c.rank() == 21) high += 2;
        }
        int raw = 80 - (bestTrumpCount - 5) * 4 - bestPairs * 4 - high;
        int target = Math.max(5, Math.min(80, (raw / 5) * 5));

        boolean forced = g.isForcedBid(seat);
        if (forced) {
            int maxAllowed = g.currentLowest == 0 ? 70 : Math.min(70, g.currentLowest - 5);
            if (maxAllowed < 5) return 0;
            int bid = Math.min(maxAllowed, Math.max(5, target));
            bid = (bid / 5) * 5;
            if (bid < 5) bid = 5;
            return bid;
        }
        if (g.currentLowest == 0) {
            return Math.max(5, target);
        }
        int maxAllowed = g.currentLowest - 5;
        if (maxAllowed < 5) return 0;
        if (target <= maxAllowed) {
            return Math.max(5, Math.min(maxAllowed, (target / 5) * 5));
        }
        // 手牌不够强则 pass；若目前无人叫到 80 且首叫已过，偶尔让目标最接近者接盘
        return 0;
    }

    // ====================== 定主 ======================
    public static String chooseTrump(GameEngine g, int seat) {
        List<Integer> hand = g.hands.get(seat);
        Suit best = Suit.SPADE;
        double bestScore = -1;
        for (Suit s : new Suit[]{Suit.SPADE, Suit.HEART, Suit.CLUB, Suit.DIAMOND}) {
            TrumpContext ctx = new TrumpContext(s);
            int trumps = 0;
            Map<Integer, Integer> pairCount = new HashMap<>();
            int sideHigh = 0;
            for (int id : hand) {
                if (ctx.isTrump(id)) {
                    trumps++;
                    pairCount.merge(ctx.pairKey(id), 1, Integer::sum);
                } else {
                    int r = CardPool.card(id).rank();
                    if (r == 14) sideHigh += 2;
                    else if (r == 13) sideHigh += 1;
                }
            }
            int pairs = 0;
            for (int c : pairCount.values()) pairs += c / 2;
            double score = trumps * 2.0 + pairs * 3.0 + sideHigh * 0.5;
            if (score > bestScore) {
                bestScore = score;
                best = s;
            }
        }
        return best.name();
    }

    // ====================== 扣底 ======================
    public static List<Integer> chooseBury(GameEngine g, int seat) {
        g.ensureCtx();
        TrumpContext ctx = g.ctx;
        List<Integer> hand = new ArrayList<>(g.hands.get(seat));
        Map<Integer, Integer> pairCount = new HashMap<>();
        for (int id : hand) pairCount.merge(ctx.pairKey(id), 1, Integer::sum);
        hand.sort(Comparator.comparingInt(id -> {
            int cost = 0;
            cost += CardPool.points(id) * 60;
            if (ctx.isTrump(id)) cost += 40;
            if (pairCount.getOrDefault(ctx.pairKey(id), 0) >= 2) cost += 25;
            cost += ctx.weight(id);
            return cost;
        }));
        return new ArrayList<>(hand.subList(0, 8));
    }

    // ====================== 出牌 ======================
    public static List<Integer> choosePlay(GameEngine g, int seat) {
        g.ensureCtx();
        List<Integer> hand = g.hands.get(seat);
        if (g.currentTrick.isEmpty()) {
            return chooseLead(g, seat, hand);
        }
        TrickPlay leadPlay = g.currentTrick.get(0);
        MoveValidator.LeadInfo lead = new MoveValidator.LeadInfo(leadPlay.pattern.group, leadPlay.cardIds.size(), leadPlay.pattern);
        return chooseFollow(g, seat, hand, lead);
    }

    private static List<Integer> chooseLead(GameEngine g, int seat, List<Integer> hand) {
        List<List<Integer>> cands = MoveValidator.generateLeadCandidates(hand, g.ctx, 400);
        if (cands.isEmpty()) return List.of(hand.get(0));
        List<Integer> best = cands.get(0);
        double bestScore = Double.NEGATIVE_INFINITY;
        for (List<Integer> mv : cands) {
            int n = mv.size();
            double avgCost = cardCost(mv, g.ctx) / n;
            double score = -avgCost;
            if (n > 1) {
                // 对子/拖拉机：一次出多张可甩掉结构牌并争取牌权；用平均成本比较，避免总成本翻倍导致永远只出单张
                score += 9.0;
                int pairs = n / 2;
                if (pairs > 1) score += 5.0 * (pairs - 1); // 拖拉机（连对）额外奖励
            }
            if (score > bestScore) {
                bestScore = score;
                best = mv;
            }
        }
        return best;
    }

    private static List<Integer> chooseFollow(GameEngine g, int seat, List<Integer> hand, MoveValidator.LeadInfo lead) {
        List<List<Integer>> cands = MoveValidator.generateFollowMoves(hand, lead, g.ctx, 200);
        if (cands.isEmpty()) {
            List<Integer> fallback = new ArrayList<>();
            for (int id : hand) {
                if (g.ctx.group(id) == lead.group) fallback.add(id);
            }
            if (fallback.size() < lead.cards) {
                for (int id : hand) if (!fallback.contains(id)) fallback.add(id);
            }
            return new ArrayList<>(fallback.subList(0, Math.min(lead.cards, fallback.size())));
        }
        int dealer = g.dealerSeat;
        int mySide = seat == dealer ? 0 : 1;
        // 当前本轮最大者
        int incIdx = TrickResolver.winnerIndex(g.currentTrick, g.ctx);
        TrickPlay incumbent = g.currentTrick.get(incIdx);
        int incSide = incumbent.seat == dealer ? 0 : 1;
        int trickPoints = 0;
        for (TrickPlay p : g.currentTrick) trickPoints += CardPool.sumPoints(p.cardIds);
        int leadGroup = lead.group;

        List<Integer> best = cands.get(0);
        double bestScore = Double.NEGATIVE_INFINITY;
        for (List<Integer> mv : cands) {
            MoveValidator.ValidatedPlay v;
            try {
                v = MoveValidator.validateFollow(hand, lead, mv, g.ctx);
            } catch (Exception e) {
                continue;
            }
            Pattern pat = v.pattern;
            TrickPlay chal = new TrickPlay(seat, mv, v.kind, pat);
            boolean win = TrickResolver.beats(chal, incumbent, leadGroup);
            int mvPoints = CardPool.sumPoints(mv);
            int pot = trickPoints + mvPoints;
            double score = -cardCost(mv, g.ctx);
            if (win) {
                score += pot * 5.0;
                if (mySide != incSide) score += 10.0;
                if (mySide == incSide && pot == 0) score -= 3.0;
                if (v.kind == MoveValidator.KIND_KILL) score -= 6.0; // 用主牌毙有代价
            } else {
                if (incSide == mySide) {
                    score += mvPoints * 4.0; // 喂分给队友
                } else {
                    score -= mvPoints * 8.0; // 不给对手送分
                }
            }
            if (score > bestScore) {
                bestScore = score;
                best = mv;
            }
        }
        return best;
    }

    private static double cardCost(List<Integer> cards, TrumpContext ctx) {
        double cost = 0;
        for (int id : cards) {
            cost += ctx.weight(id);
            if (ctx.isTrump(id)) cost += 18;
            cost += CardPool.points(id) * 4.0;
        }
        return cost;
    }
}
