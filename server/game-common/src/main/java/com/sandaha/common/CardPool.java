package com.sandaha.common;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 92 张牌池：两副牌去掉 3、4（每副 46 张）。id 0..91 全局唯一。
 * 花色顺序：SPADE(22张) HEART(22) CLUB(22) DIAMOND(22) 小王(2) 大王(2)。
 */
public final class CardPool {
    public static final int CARD_COUNT = 92;
    private static final int[] SUIT_RANKS = {5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 17};
    private static final List<Card> ALL;
    private static final Card[] BY_ID = new Card[CARD_COUNT];

    static {
        List<Card> list = new ArrayList<>(CARD_COUNT);
        int type = 0;
        for (Suit s : new Suit[]{Suit.SPADE, Suit.HEART, Suit.CLUB, Suit.DIAMOND}) {
            for (int r : SUIT_RANKS) {
                for (int copy = 0; copy < 2; copy++) {
                    Card c = new Card(type * 2 + copy, s, r, copy);
                    list.add(c);
                }
                type++;
            }
        }
        for (int r : new int[]{20, 21}) {
            for (int copy = 0; copy < 2; copy++) {
                Card c = new Card(type * 2 + copy, Suit.JOKER, r, copy);
                list.add(c);
            }
            type++;
        }
        if (list.size() != CARD_COUNT) throw new IllegalStateException("card pool size " + list.size());
        for (Card c : list) {
            if (BY_ID[c.id()] != null) throw new IllegalStateException("dup card id " + c.id());
            BY_ID[c.id()] = c;
        }
        ALL = Collections.unmodifiableList(list);
    }

    private CardPool() {}

    public static List<Card> all() { return ALL; }

    public static Card card(int id) { return BY_ID[id]; }

    public static int points(int cardId) {
        int r = BY_ID[cardId].rank();
        if (r == 5) return 5;
        if (r == 10 || r == 13) return 10;
        return 0;
    }

    public static boolean isPointCard(int cardId) {
        return points(cardId) > 0;
    }

    public static int sumPoints(List<Integer> cardIds) {
        int s = 0;
        for (int id : cardIds) s += points(id);
        return s;
    }

    public static boolean isConstantTrumpRank(int rank) {
        return rank == 15 || rank == 17 || rank == 20 || rank == 21;
    }

    public static boolean isJoker(int cardId) {
        return BY_ID[cardId].suit() == Suit.JOKER;
    }
}
