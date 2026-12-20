package com.sandaha.common;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class PatternParser {
    private PatternParser() {}

    /** 结构评分：拖拉机匹配对数优先，其次总对数（总对数越大越优）。 */
    public record StructScore(int matchedPairs, int totalPairs) implements Comparable<StructScore> {
        @Override
        public int compareTo(StructScore o) {
            int c = Integer.compare(this.matchedPairs, o.matchedPairs);
            if (c != 0) return c;
            return Integer.compare(this.totalPairs, o.totalPairs);
        }
    }

    public static Pattern parse(List<Integer> cardIds, TrumpContext ctx) {
        if (cardIds == null || cardIds.isEmpty()) throw new RuleException(30009, "未选择任何牌");
        Set<Integer> seen = new HashSet<>();
        int group = -1;
        Map<Integer, Integer> typeCounts = new HashMap<>();
        List<Integer> levels = new ArrayList<>(cardIds.size());
        for (int id : cardIds) {
            if (id < 0 || id >= CardPool.CARD_COUNT) throw new RuleException(30006, "非法牌");
            if (!seen.add(id)) throw new RuleException(30006, "重复的牌");
            int g = ctx.group(id);
            if (group == -1) group = g;
            else if (group != g) throw new RuleException(30008, "所出的牌必须属于同一门");
            typeCounts.merge(id / 2, 1, Integer::sum); // id/2 标识同花色同点数的牌型（两副共 2 张）
            levels.add(ctx.levelIdx(id));
        }
        Pattern p = new Pattern();
        p.group = group;
        p.cards = cardIds.size();
        int maxL = ctx.maxLevelOfGroup(group);
        int[] pairsAtLevel = new int[maxL + 1];
        int totalPairs = 0;
        int singles = 0;
        for (Map.Entry<Integer, Integer> e : typeCounts.entrySet()) {
            int lv = ctx.levelIdx(e.getKey() * 2);
            if (e.getValue() >= 2) {
                pairsAtLevel[lv]++;
                totalPairs++;
            } else {
                singles++;
            }
        }
        List<Integer> tractorLens = new ArrayList<>();
        int tractorPairs = 0;
        int l = 0;
        while (l <= maxL) {
            if (pairsAtLevel[l] >= 1) {
                int start = l;
                while (l <= maxL && pairsAtLevel[l] >= 1) l++;
                int len = l - start;
                if (len >= 2) {
                    tractorLens.add(len);
                    tractorPairs += len;
                }
            } else {
                l++;
            }
        }
        tractorLens.sort(Comparator.reverseOrder());
        levels.sort(Comparator.reverseOrder());
        p.tractorLengths = tractorLens;
        p.tractorPairs = tractorPairs;
        p.pairs = totalPairs - tractorPairs;
        p.singles = singles;
        p.levelsDesc = levels;

        if (p.cards == 1) {
            p.isThrow = false;
        } else if (p.cards == 2 && p.tractorPairs == 0 && p.pairs == 1 && p.singles == 0) {
            p.isThrow = false;
        } else if (p.tractorLengths.size() == 1 && p.cards % 2 == 0 && p.tractorPairs == p.cards / 2
                && p.pairs == 0 && p.singles == 0) {
            p.isThrow = false;
        } else {
            p.isThrow = true;
        }
        return p;
    }

    /** 直接用已解析牌型计算跟牌结构评分。 */
    public static StructScore scorePattern(Pattern cand, Pattern lead) {
        int matched = matchTractors(lead.tractorLengths, cand.tractorLengths);
        return new StructScore(matched, cand.tractorPairs + cand.pairs);
    }

    public static int[] countsByLevel(List<Integer> cards, TrumpContext ctx, int group) {
        int[] counts = new int[TrumpContext.MAX_LEVELS];
        for (int id : cards) {
            if (ctx.group(id) == group) counts[ctx.levelIdx(id)]++;
        }
        return counts;
    }

    /** 从"各等级张数"计算结构评分。 */
    public static StructScore scoreOfCounts(int[] counts, Pattern lead) {
        int totalPairs = 0;
        List<Integer> candTractors = new ArrayList<>();
        int l = 0;
        while (l < counts.length) {
            totalPairs += counts[l] / 2;
            l++;
        }
        l = 0;
        while (l < counts.length) {
            if (counts[l] >= 2) {
                int start = l;
                while (l < counts.length && counts[l] >= 2) l++;
                int len = l - start;
                if (len >= 2) candTractors.add(len);
            } else {
                l++;
            }
        }
        candTractors.sort(Comparator.reverseOrder());
        int matched = matchTractors(lead.tractorLengths, candTractors);
        return new StructScore(matched, totalPairs);
    }

    /** 把候选拖拉机长度按降序贪心匹配到首家拖拉机需求上。 */
    public static int matchTractors(List<Integer> leadLengths, List<Integer> candLengths) {
        int[] rem = new int[candLengths.size()];
        for (int i = 0; i < rem.length; i++) rem[i] = candLengths.get(i);
        int matched = 0;
        for (int need : leadLengths) {
            for (int j = 0; j < rem.length; j++) {
                if (rem[j] >= need) {
                    rem[j] -= need;
                    matched += need;
                    break;
                }
            }
        }
        return matched;
    }

    /** 枚举从 availCounts 中选 need 张可达到的最大结构评分。 */
    public static StructScore maxScore(int[] availCounts, int need, Pattern lead) {
        if (need <= 0) return new StructScore(0, 0);
        int total = 0;
        List<Integer> active = new ArrayList<>();
        for (int l = 0; l < availCounts.length; l++) {
            total += availCounts[l];
            if (availCounts[l] > 0) active.add(l);
        }
        if (need > total) return new StructScore(0, 0);
        int[] suffix = new int[active.size() + 1];
        for (int i = active.size() - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + availCounts[active.get(i)];
        int[] chosen = new int[availCounts.length];
        StructScore[] best = {null};
        dfsMax(0, need, active, availCounts, suffix, chosen, lead, best);
        return best[0] == null ? new StructScore(0, 0) : best[0];
    }

    private static void dfsMax(int idx, int remaining, List<Integer> active, int[] avail, int[] suffix,
                               int[] chosen, Pattern lead, StructScore[] best) {
        if (remaining == 0) {
            StructScore s = scoreOfCounts(chosen, lead);
            if (best[0] == null || s.compareTo(best[0]) > 0) best[0] = s;
            return;
        }
        if (idx >= active.size() || suffix[idx] < remaining) return;
        int l = active.get(idx);
        int maxTake = Math.min(avail[l], remaining);
        for (int c = 0; c <= maxTake; c++) {
            chosen[l] = c;
            dfsMax(idx + 1, remaining - c, active, avail, suffix, chosen, lead, best);
        }
        chosen[l] = 0;
    }

    /** 毙牌结构是否覆盖首家牌型：拖拉机匹配对数足够，且总对数不少于首家。 */
    public static boolean structureCovers(Pattern cand, Pattern lead) {
        int matched = matchTractors(lead.tractorLengths, cand.tractorLengths);
        int candTotalPairs = cand.tractorPairs + cand.pairs;
        int needTotalPairs = lead.tractorPairs + lead.pairs;
        return matched >= lead.tractorPairs && candTotalPairs >= needTotalPairs;
    }
}
