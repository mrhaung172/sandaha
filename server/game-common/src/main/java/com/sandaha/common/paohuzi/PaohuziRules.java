package com.sandaha.common.paohuzi;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Random;

/** 四人字牌。0..9 对应一至十，10..19 对应壹至拾，每种四张。 */
public final class PaohuziRules {
    private PaohuziRules() {}

    public record Deal(List<List<Integer>> hands, List<Integer> pile) {}

    public static Deal deal(int dealer, long seed) {
        var deck = new ArrayList<Integer>(80);
        for (int face = 0; face < 20; face++) deck.addAll(Collections.nCopies(4, face));
        Collections.shuffle(deck, new Random(seed));
        List<List<Integer>> hands = new ArrayList<>(4);
        for (int seat = 0; seat < 4; seat++) hands.add(new ArrayList<>(15));
        for (int i = 0; i < 57; i++) hands.get((dealer + i) % 4).add(deck.get(i));
        hands.forEach(Collections::sort);
        return new Deal(hands, new ArrayList<>(deck.subList(57, 80)));
    }

    public static boolean red(int face) {
        int rank = face % 10 + 1;
        return rank == 2 || rank == 7 || rank == 10;
    }

    public enum Kind { CHI, PENG, KAN, WEI, PAO, TI, PAIR }

    public record Meld(Kind kind, List<Integer> cards) {
        public int points() {
            int face = cards.getFirst();
            boolean big = face >= 10;
            return switch (kind) {
                case CHI -> {
                    int base = big ? 10 : 0;
                    boolean special = cards.equals(List.of(base, base + 1, base + 2))
                            || cards.equals(List.of(base + 1, base + 6, base + 9));
                    yield special ? (big ? 6 : 3) : 0;
                }
                case PENG -> big ? 3 : 1;
                case WEI, KAN -> big ? 6 : 3;
                case PAO -> big ? 9 : 6;
                case TI -> big ? 12 : 9;
                case PAIR -> 0;
            };
        }
    }

    public record Score(int huxi, int units, int reds, String pattern, int multiplier,
                        boolean selfDraw, int payer, int[] delta) {}

    public static Score score(int huxi, int reds, boolean redBlack, boolean selfDraw, int stake, int winner, int payer) {
        if (huxi < 6) throw new IllegalArgumentException("未满 6 胡");
        int units = 1 + (huxi - 6) / 3;
        int factor = !redBlack ? 1 : reds == 0 ? 5 : reds == 1 ? 3 : reds >= 10 ? 4 : reds >= 8 ? 2 : 1;
        String pattern = switch (factor) {
            case 5 -> "黑胡";
            case 3 -> "一点红";
            case 4 -> "大红";
            case 2 -> "小红";
            default -> "平胡";
        };
        int each = stake * units * factor * (selfDraw ? 2 : 1);
        int[] delta = new int[4];
        if (payer >= 0) delta[payer] = -3 * each;
        else java.util.Arrays.fill(delta, -each);
        delta[winner] = 3 * each;
        return new Score(huxi, units, reds, pattern, factor, selfDraw, payer, delta);
    }

    static int points(List<Meld> melds) {
        return melds.stream().mapToInt(Meld::points).sum();
    }

    // 同一张牌可能组成顺子、二七十或大小绞。每组三张按牌面排序。
    static List<List<Integer>> phrases(int face) {
        int base = face / 10 * 10;
        List<List<Integer>> result = new ArrayList<>();
        for (int i = Math.max(base, face - 2); i <= Math.min(base + 7, face); i++)
            result.add(List.of(i, i + 1, i + 2));
        if (red(face)) result.add(List.of(base + 1, base + 6, base + 9));
        int small = face % 10;
        result.add(List.of(small, small, small + 10));
        result.add(List.of(small, small + 10, small + 10));
        return result;
    }

    static List<Integer> subtract(List<Integer> hand, List<Integer> cards) {
        var rest = new ArrayList<>(hand);
        for (Integer c : cards) if (!rest.remove(c)) return null;
        return rest;
    }

    /** 起手坎不能拆。外来的第三张组成明碰，自摸第三张算偎。 */
    static List<Meld> winningGroups(List<Integer> hand, List<Meld> exposed, int incoming, boolean self) {
        var rest = new ArrayList<>(hand);
        var locked = new ArrayList<>(exposed);
        for (int face = 0; face < 20; face++) {
            int count = Collections.frequency(hand, face);
            if (count < 3) continue;
            rest.removeAll(List.of(face));
            locked.add(new Meld(count == 4 ? Kind.TI : Kind.KAN, Collections.nCopies(count, face)));
        }
        if (incoming >= 0) {
            rest.add(incoming);
            rest.sort(Integer::compare);
        }
        boolean pair = locked.stream().anyMatch(m -> m.cards.size() == 4);
        if (rest.size() != (5 - locked.size()) * 3 - (pair ? 1 : 0)) return List.of();
        List<List<Meld>> wins = new ArrayList<>();
        split(rest, locked, pair, self, wins);
        return wins.stream().filter(w -> points(w) >= 6)
                .max(Comparator.comparingInt(PaohuziRules::points)).orElse(List.of());
    }

    private static void split(List<Integer> rest, List<Meld> path, boolean pair, boolean self, List<List<Meld>> wins) {
        if (rest.isEmpty()) {
            if (!pair) wins.add(List.copyOf(path));
            return;
        }
        int face = rest.getFirst();
        var options = new ArrayList<Meld>();
        int count = Collections.frequency(rest, face);
        if (pair && count >= 2) options.add(new Meld(Kind.PAIR, List.of(face, face)));
        if (count == 3) options.add(new Meld(self ? Kind.WEI : Kind.PENG, List.of(face, face, face)));
        for (var cards : phrases(face)) {
            if (cards.getFirst() == face) options.add(new Meld(Kind.CHI, cards));
        }
        for (Meld meld : options) {
            var next = subtract(rest, meld.cards);
            if (next == null) continue;
            path.add(meld);
            split(next, path, pair && meld.kind != Kind.PAIR, self, wins);
            path.removeLast();
        }
    }
}
