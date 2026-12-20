package com.sandaha.common;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class MoveValidator {
    public static final int KIND_SAME = 0;
    public static final int KIND_KILL = 1;
    public static final int KIND_DISCARD = 2;
    public static final int KIND_MIXED = 3;

    private MoveValidator() {}

    public static class LeadInfo {
        public int group;
        public int cards;
        public Pattern pattern;

        public LeadInfo() {}

        public LeadInfo(int group, int cards, Pattern pattern) {
            this.group = group;
            this.cards = cards;
            this.pattern = pattern;
        }
    }

    public static class ValidatedPlay {
        public List<Integer> cardIds = new ArrayList<>();
        public int kind;
        public Pattern pattern;
        public boolean downgraded;
    }

    public static ValidatedPlay validateLead(List<Integer> cardIds, List<List<Integer>> otherHands,
                                             TrumpContext ctx, boolean onlyTrump) {
        Pattern p = PatternParser.parse(cardIds, ctx);
        if (p.isThrow && onlyTrump && p.group != 0) {
            throw new RuleException(30010, "仅主牌可以甩牌");
        }
        ValidatedPlay v = new ValidatedPlay();
        v.cardIds = new ArrayList<>(cardIds);
        v.kind = KIND_SAME;
        v.pattern = p;
        if (p.isThrow) {
            if (!isThrowMax(cardIds, ctx, otherHands)) {
                int lowest = lowestCard(cardIds, ctx);
                v.cardIds = new ArrayList<>(List.of(lowest));
                v.downgraded = true;
                v.pattern = PatternParser.parse(v.cardIds, ctx);
                v.kind = KIND_SAME;
            }
        }
        return v;
    }

    public static ValidatedPlay validateFollow(List<Integer> hand, LeadInfo lead, List<Integer> cardIds, TrumpContext ctx) {
        if (cardIds == null || cardIds.isEmpty()) throw new RuleException(30007, "请选择要出的牌");
        Set<Integer> handSet = new HashSet<>(hand);
        Set<Integer> seen = new HashSet<>();
        for (int id : cardIds) {
            if (!seen.add(id)) throw new RuleException(30006, "重复出牌");
            if (!handSet.contains(id)) throw new RuleException(30006, "手牌不存在");
        }
        int need = lead.cards;
        if (cardIds.size() != need) throw new RuleException(30007, "出牌张数必须为 " + need + " 张");
        List<Integer> hg = new ArrayList<>();
        for (int id : hand) if (ctx.group(id) == lead.group) hg.add(id);
        ValidatedPlay v = new ValidatedPlay();
        v.cardIds = new ArrayList<>(cardIds);
        if (hg.size() < need) {
            Set<Integer> hgSet = new HashSet<>(hg);
            if (!seen.containsAll(hgSet)) {
                throw new RuleException(30008, "手牌中有首门牌时必须先出该门牌");
            }
            boolean allSame = true;
            int g0 = -1;
            for (int id : cardIds) {
                int g = ctx.group(id);
                if (g0 == -1) g0 = g;
                else if (g != g0) { allSame = false; break; }
            }
            if (hg.isEmpty() && allSame) {
                Pattern p = PatternParser.parse(cardIds, ctx);
                v.pattern = p;
                if (g0 == 0 && lead.group != 0 && PatternParser.structureCovers(p, lead.pattern)) {
                    v.kind = KIND_KILL;
                } else {
                    v.kind = KIND_DISCARD;
                }
            } else {
                v.kind = KIND_MIXED;
                v.pattern = null;
            }
            return v;
        }
        // 手牌首门数量充足：必须全出首门并满足结构最大评分
        for (int id : cardIds) {
            if (ctx.group(id) != lead.group) throw new RuleException(30008, "必须跟首家花色");
        }
        Pattern p = PatternParser.parse(cardIds, ctx);
        PatternParser.StructScore candScore = PatternParser.scorePattern(p, lead.pattern);
        TypeChoiceResult bestRes = enumerateBestTypeSelections(hg, ctx, need, lead.pattern);
        PatternParser.StructScore max = bestRes.best() != null ? bestRes.best() : new PatternParser.StructScore(0, 0);
        if (candScore.compareTo(max) < 0) {
            throw new RuleException(30009, "牌型不符：有拖拉机/对子必须优先出");
        }
        v.kind = KIND_SAME;
        v.pattern = p;
        return v;
    }

    public static LeadInfo leadInfo(List<Integer> cardIds, TrumpContext ctx) {
        Pattern p = PatternParser.parse(cardIds, ctx);
        return new LeadInfo(p.group, p.cards, p);
    }

    public static int lowestCard(List<Integer> cardIds, TrumpContext ctx) {
        int best = cardIds.get(0);
        for (int id : cardIds) {
            if (ctx.weight(id) < ctx.weight(best) || (ctx.weight(id) == ctx.weight(best) && id < best)) best = id;
        }
        return best;
    }

    /** 甩牌最大性校验：拆分比较单元（对子必须是同花色同点数两张），任何一家同门能管住任一单元则失败。 */
    public static boolean isThrowMax(List<Integer> cardIds, TrumpContext ctx, List<List<Integer>> otherHands) {
        int group = ctx.group(cardIds.get(0));
        int maxL = ctx.maxLevelOfGroup(group);
        int[] pairsAt = new int[TrumpContext.MAX_LEVELS];
        int[] singlesAt = new int[TrumpContext.MAX_LEVELS];
        Map<Integer, Integer> typeCounts = new HashMap<>();
        for (int id : cardIds) typeCounts.merge(id / 2, 1, Integer::sum);
        for (Map.Entry<Integer, Integer> e : typeCounts.entrySet()) {
            int lv = ctx.levelIdx(e.getKey() * 2);
            if (e.getValue() >= 2) pairsAt[lv]++;
            else singlesAt[lv]++;
        }
        List<int[]> otherPairs = new ArrayList<>();
        List<int[]> otherHas = new ArrayList<>();
        if (otherHands != null) {
            for (List<Integer> h : otherHands) {
                if (h == null) continue;
                int[] pAt = new int[TrumpContext.MAX_LEVELS];
                int[] has = new int[TrumpContext.MAX_LEVELS];
                Map<Integer, Integer> tc = new HashMap<>();
                for (int id : h) if (ctx.group(id) == group) tc.merge(id / 2, 1, Integer::sum);
                for (Map.Entry<Integer, Integer> e : tc.entrySet()) {
                    int lv = ctx.levelIdx(e.getKey() * 2);
                    has[lv] = 1;
                    if (e.getValue() >= 2) pAt[lv]++;
                }
                otherPairs.add(pAt);
                otherHas.add(has);
            }
        }
        // 拆分拖拉机段（优先按最长连续段；同花色对子才算一对）
        int l = 0;
        while (l <= maxL) {
            if (pairsAt[l] >= 1) {
                int start = l;
                while (l <= maxL && pairsAt[l] >= 1) l++;
                int len = l - start;
                if (len >= 2) {
                    int top = l - 1;
                    if (canBeatTractorTypes(otherPairs, len, top, maxL)) return false;
                    for (int k = start; k < l; k++) pairsAt[k]--;
                }
            } else {
                l++;
            }
        }
        for (int lv = 0; lv <= maxL; lv++) {
            while (pairsAt[lv] > 0) {
                if (canBeatPairTypes(otherPairs, lv, maxL)) return false;
                pairsAt[lv]--;
            }
            for (int i = 0; i < singlesAt[lv]; i++) {
                if (canBeatSingleCards(otherHas, lv, maxL)) return false;
            }
        }
        return true;
    }

    private static boolean canBeatSingleCards(List<int[]> othersHas, int level, int maxL) {
        for (int[] has : othersHas) {
            for (int l = level + 1; l <= maxL; l++) if (has[l] > 0) return true;
        }
        return false;
    }

    private static boolean canBeatPairTypes(List<int[]> othersPairs, int level, int maxL) {
        for (int[] oc : othersPairs) {
            for (int l = level + 1; l <= maxL; l++) if (oc[l] > 0) return true;
        }
        return false;
    }

    private static boolean canBeatTractorTypes(List<int[]> othersPairs, int len, int topLevel, int maxL) {
        for (int[] oc : othersPairs) {
            for (int s = 0; s + len - 1 <= maxL; s++) {
                int top = s + len - 1;
                if (top <= topLevel) continue;
                boolean ok = true;
                for (int k = s; k <= top; k++) {
                    if (oc[k] < 1) { ok = false; break; }
                }
                if (ok) return true;
            }
        }
        return false;
    }

    // ====================== 可出牌提示 / 着法生成 ======================

    public record FollowHint(List<Integer> selectable, List<Integer> mandatory) {}

    /**
     * 计算跟牌时哪些手牌可能被合法选中（用于客户端把不能出的牌置灰不可选）。
     * 首门不足：全部手牌都可能作为补齐牌，其中首门牌必选（mandatory）。
     * 首门充足：只有首门牌可能出，且必须是某个达到最大结构评分的组合成员。
     */
    public record TypeChoiceResult(List<List<Integer>> types, List<int[]> vectors, PatternParser.StructScore best) {}

    public static FollowHint selectableFollow(List<Integer> hand, LeadInfo lead, TrumpContext ctx) {
        int need = lead.cards;
        List<Integer> hg = new ArrayList<>();
        for (int id : hand) if (ctx.group(id) == lead.group) hg.add(id);
        if (hg.size() < need) {
            return new FollowHint(new ArrayList<>(hand), new ArrayList<>(hg));
        }
        TypeChoiceResult res = enumerateBestTypeSelections(hg, ctx, need, lead.pattern);
        boolean[] usedType = new boolean[res.types().size()];
        for (int[] v : res.vectors()) {
            for (int i = 0; i < v.length; i++) if (v[i] > 0) usedType[i] = true;
        }
        List<Integer> selectable = new ArrayList<>();
        for (int i = 0; i < usedType.length; i++) {
            if (usedType[i]) selectable.addAll(res.types().get(i));
        }
        if (selectable.isEmpty()) selectable.addAll(hg);
        return new FollowHint(selectable, List.of());
    }

    /**
     * 枚举从 hg（首门手牌）中选 need 张、能达到最大结构评分的选法。
     * 同花色同点数两张（id/2 相同）才算一对；不同花色 7 只是单张。
     */
    public static TypeChoiceResult enumerateBestTypeSelections(List<Integer> hg, int need, Pattern lead, TrumpContext ctx) {
        Map<Integer, List<Integer>> byType = new HashMap<>();
        for (int id : hg) byType.computeIfAbsent(id / 2, k -> new ArrayList<>()).add(id);
        List<List<Integer>> types = new ArrayList<>(byType.values());
        int t = types.size();
        int[] avail = new int[t];
        int[] levels = new int[t];
        for (int i = 0; i < t; i++) {
            avail[i] = types.get(i).size();
            levels[i] = ctx.levelIdx(types.get(i).get(0));
        }
        int[] suffix = new int[t + 1];
        for (int i = t - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + avail[i];
        int[] chosen = new int[t];
        PatternParser.StructScore[] best = {null};
        List<int[]> vectors = new ArrayList<>();
        int[] nodes = {0};
        dfsTypeSel(0, need, avail, levels, suffix, chosen, lead, best, vectors, 4000, nodes);
        return new TypeChoiceResult(types, vectors, best[0]);
    }

    public static TypeChoiceResult enumerateBestTypeSelections(List<Integer> hg, TrumpContext ctx, int need, Pattern lead) {
        return enumerateBestTypeSelections(hg, need, lead, ctx);
    }

    private static void dfsTypeSel(int idx, int remaining, int[] avail, int[] levels, int[] suffix,
                                   int[] chosen, Pattern lead, PatternParser.StructScore[] best,
                                   List<int[]> vectors, int vectorLimit, int[] nodes) {
        if (nodes[0]++ > 250000) return;
        if (remaining == 0) {
            int[] pairsAt = new int[TrumpContext.MAX_LEVELS];
            int totalPairs = 0;
            for (int i = 0; i < avail.length; i++) {
                if (chosen[i] == 2) {
                    pairsAt[levels[i]]++;
                    totalPairs++;
                }
            }
            List<Integer> lens = new ArrayList<>();
            int l = 0;
            while (l < pairsAt.length) {
                if (pairsAt[l] >= 1) {
                    int start = l;
                    while (l < pairsAt.length && pairsAt[l] >= 1) l++;
                    int len = l - start;
                    if (len >= 2) lens.add(len);
                } else {
                    l++;
                }
            }
            lens.sort(Comparator.reverseOrder());
            int matched = PatternParser.matchTractors(lead.tractorLengths, lens);
            PatternParser.StructScore s = new PatternParser.StructScore(matched, totalPairs);
            if (best[0] == null || s.compareTo(best[0]) > 0) {
                best[0] = s;
                vectors.clear();
                vectors.add(chosen.clone());
            } else if (s.compareTo(best[0]) == 0 && vectors.size() < vectorLimit) {
                vectors.add(chosen.clone());
            }
            return;
        }
        if (idx >= avail.length || suffix[idx] < remaining) return;
        int maxTake = Math.min(avail[idx], remaining);
        for (int c = 0; c <= maxTake; c++) {
            chosen[idx] = c;
            dfsTypeSel(idx + 1, remaining - c, avail, levels, suffix, chosen, lead, best, vectors, vectorLimit, nodes);
        }
        chosen[idx] = 0;
    }

    /** 首出候选：单张、对子、拖拉机（避免甩牌），最多 maxMoves 个。 */
    public static List<List<Integer>> generateLeadCandidates(List<Integer> hand, TrumpContext ctx, int maxMoves) {
        List<List<Integer>> out = new ArrayList<>();
        for (int g = 0; g <= 4 && out.size() < maxMoves; g++) {
            Map<Integer, Map<Integer, List<Integer>>> byLevelType = new HashMap<>();
            for (int id : hand) {
                if (ctx.group(id) == g) {
                    byLevelType.computeIfAbsent(ctx.levelIdx(id), k -> new HashMap<>())
                            .computeIfAbsent(id / 2, k -> new ArrayList<>()).add(id);
                }
            }
            if (byLevelType.isEmpty()) continue;
            List<Integer> levels = new ArrayList<>(byLevelType.keySet());
            levels.sort(Integer::compareTo);
            // 单张（每个牌型取一张代表）
            for (int lv : levels) {
                if (out.size() >= maxMoves) break;
                for (List<Integer> typeCards : byLevelType.get(lv).values()) {
                    if (out.size() >= maxMoves) break;
                    out.add(List.of(typeCards.get(0)));
                }
            }
            // 对子（必须是同花色同点数的两张）
            for (int lv : levels) {
                if (out.size() >= maxMoves) break;
                for (List<Integer> typeCards : byLevelType.get(lv).values()) {
                    if (typeCards.size() >= 2 && out.size() < maxMoves) {
                        out.add(List.of(typeCards.get(0), typeCards.get(1)));
                    }
                }
            }
            // 拖拉机：每个等级取一个可用的同花色对子，连续等级组成
            int maxL = ctx.maxLevelOfGroup(g);
            int i = 0;
            while (i <= maxL && out.size() < maxMoves) {
                List<Integer> pairAtLevel = firstPairAtLevel(byLevelType.get(i));
                if (pairAtLevel != null) {
                    int start = i;
                    while (i <= maxL && firstPairAtLevel(byLevelType.get(i)) != null) i++;
                    int runLen = i - start;
                    if (runLen >= 2) {
                        for (int len = Math.min(runLen, 4); len >= 2 && out.size() < maxMoves; len--) {
                            for (int s = start; s + len <= i && out.size() < maxMoves; s++) {
                                List<Integer> mv = new ArrayList<>(len * 2);
                                for (int lv = s; lv < s + len; lv++) {
                                    List<Integer> pair = firstPairAtLevel(byLevelType.get(lv));
                                    mv.add(pair.get(0));
                                    mv.add(pair.get(1));
                                }
                                out.add(mv);
                            }
                        }
                    }
                } else {
                    i++;
                }
            }
        }
        return out;
    }

    private static List<Integer> firstPairAtLevel(Map<Integer, List<Integer>> typeMap) {
        if (typeMap == null) return null;
        for (List<Integer> cards : typeMap.values()) {
            if (cards.size() >= 2) return cards;
        }
        return null;
    }

    /** 跟牌合法候选（供 AI 使用，保证全部通过 validateFollow）。 */
    public static List<List<Integer>> generateFollowMoves(List<Integer> hand, LeadInfo lead, TrumpContext ctx, int maxMoves) {
        List<List<Integer>> out = new ArrayList<>();
        int need = lead.cards;
        List<Integer> hg = new ArrayList<>();
        List<Integer> others = new ArrayList<>();
        for (int id : hand) {
            if (ctx.group(id) == lead.group) hg.add(id);
            else others.add(id);
        }
        if (hg.size() < need) {
            List<Integer> fixed = new ArrayList<>(hg);
            int k = need - hg.size();
            // 垫牌候选：优先低价值、非分牌、非主牌
            List<Integer> sortedOthers = new ArrayList<>(others);
            sortedOthers.sort(Comparator.comparingInt((Integer id) -> discardCost(id, ctx))
                    .thenComparingInt(id -> id));
            if (k > 0 && sortedOthers.size() >= k) {
                List<Integer> mv = new ArrayList<>(fixed);
                mv.addAll(sortedOthers.subList(0, k));
                out.add(mv);
            }
            // 毙牌候选：仅当手中已无首门牌且首门为副牌
            if (hg.isEmpty() && lead.group != 0) {
                List<List<Integer>> kills = findKillCandidates(hand, need, lead, ctx, 4, 20000);
                for (List<Integer> kill : kills) {
                    if (out.size() >= maxMoves) break;
                    out.add(kill);
                }
            }
            if (out.isEmpty()) {
                List<Integer> mv = new ArrayList<>(fixed);
                for (int i = 0; i < k && i < sortedOthers.size(); i++) mv.add(sortedOthers.get(i));
                out.add(mv);
            }
            return out;
        }
        // 必须全从首门中选 need 张：枚举所有达到最大结构评分的组合（同花色同点数两张才算对）
        TypeChoiceResult res = enumerateBestTypeSelections(hg, ctx, need, lead.pattern);
        for (int[] vec : res.vectors()) {
            if (out.size() >= maxMoves) break;
            List<Integer> mv = new ArrayList<>(need);
            for (int i = 0; i < vec.length; i++) {
                int c = vec[i];
                List<Integer> cards = res.types().get(i);
                for (int k = 0; k < c && k < cards.size(); k++) mv.add(cards.get(k));
            }
            if (mv.size() == need) out.add(mv);
        }
        if (out.isEmpty()) {
            out.add(new ArrayList<>(hg.subList(0, Math.min(need, hg.size()))));
        }
        return out;
    }

    private static int discardCost(int id, TrumpContext ctx) {
        int cost = ctx.isTrump(id) ? 1000 : 0;
        cost += CardPool.points(id) * 50;
        cost += ctx.weight(id);
        return cost;
    }

    private static List<List<Integer>> findKillCandidates(List<Integer> hand, int need, LeadInfo lead,
                                                          TrumpContext ctx, int limit, int nodeCap) {
        List<List<Integer>> kills = new ArrayList<>();
        List<Integer> trumps = new ArrayList<>();
        for (int id : hand) if (ctx.isTrump(id)) trumps.add(id);
        if (trumps.size() < need) return kills;
        TypeChoiceResult res = enumerateBestTypeSelections(trumps, ctx, need, lead.pattern);
        if (res.best() == null) return kills;
        int needTotalPairs = lead.pattern.tractorPairs + lead.pattern.pairs;
        if (res.best().matchedPairs() < lead.pattern.tractorPairs || res.best().totalPairs() < needTotalPairs) {
            return kills;
        }
        for (int[] vec : res.vectors()) {
            if (kills.size() >= limit) break;
            List<Integer> mv = new ArrayList<>(need);
            for (int i = 0; i < vec.length; i++) {
                List<Integer> cards = res.types().get(i);
                for (int k = 0; k < vec[i] && k < cards.size(); k++) mv.add(cards.get(k));
            }
            if (mv.size() == need) kills.add(mv);
        }
        return kills;
    }
}
