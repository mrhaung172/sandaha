package com.sandaha.common;

/**
 * 单局将牌上下文：由主花色生成。
 * group: 0=主牌门, 1=黑桃, 2=红桃, 3=梅花, 4=方片。
 * levelIdx: 同门内压缩等级索引（从小到大），用于成对与拖拉机相邻判断。
 */
public final class TrumpContext {
    public static final int GROUP_TRUMP = 0;
    public static final int MAX_LEVELS = 15;

    private final Suit trumpSuit; // null = 无主
    private final int[] group = new int[CardPool.CARD_COUNT];
    private final int[] levelIdx = new int[CardPool.CARD_COUNT];
    private final int[] weight = new int[CardPool.CARD_COUNT];

    public TrumpContext(Suit trumpSuit) {
        this.trumpSuit = trumpSuit;
        boolean noTrump = trumpSuit == null;
        for (Card c : CardPool.all()) {
            int id = c.id();
            boolean isT;
            int g;
            if (c.suit() == Suit.JOKER || CardPool.isConstantTrumpRank(c.rank())) {
                isT = true;
                g = GROUP_TRUMP;
            } else if (!noTrump && c.suit() == trumpSuit) {
                isT = true;
                g = GROUP_TRUMP;
            } else {
                isT = false;
                g = sideGroup(c.suit());
            }
            group[id] = g;
            if (isT) {
                int idx;
                if (c.rank() == 21) idx = noTrump ? 3 : 14;
                else if (c.rank() == 20) idx = noTrump ? 2 : 13;
                else if (c.rank() == 17) idx = noTrump ? 1 : (c.suit() == trumpSuit ? 12 : 11);
                else if (c.rank() == 15) idx = noTrump ? 0 : (c.suit() == trumpSuit ? 10 : 9);
                else idx = sideRankIdx(c.rank()); // 主5..主A => 0..8
                levelIdx[id] = idx;
                // 无主：2(97) < 7(98) < 小王(99) < 大王(100)
                weight[id] = noTrump ? 97 + idx : 86 + idx;
            } else {
                int idx = sideRankIdx(c.rank()); // 5,6,8,9,10,J,Q,K,A -> 0..8
                levelIdx[id] = idx;
                weight[id] = 6 + idx; // 5..A => 6..14
            }
        }
    }

    public Suit trumpSuit() { return trumpSuit; }
    public boolean isNoTrump() { return trumpSuit == null; }
    public int group(int cardId) { return group[cardId]; }
    public boolean isTrump(int cardId) { return group[cardId] == GROUP_TRUMP; }
    public int levelIdx(int cardId) { return levelIdx[cardId]; }
    public int weight(int cardId) { return weight[cardId]; }

    /**
     * 成对分组键：两副牌中同一张牌（同花色同点数）的两张共享一键。
     * 例如两张♥7 可成对；♠7 + ♥7 虽同为副7等级，但属于不同牌型，不能成对。
     */
    public int pairKey(int cardId) {
        return cardId / 2;
    }

    public int maxLevelOfGroup(int g) {
        return g == GROUP_TRUMP ? (trumpSuit == null ? 3 : 14) : 8;
    }

    public static int sideGroup(Suit s) {
        return switch (s) {
            case SPADE -> 1;
            case HEART -> 2;
            case CLUB -> 3;
            case DIAMOND -> 4;
            default -> 0;
        };
    }

    public static String groupLabel(int g) {
        return switch (g) {
            case 0 -> "主牌";
            case 1 -> "黑桃";
            case 2 -> "红桃";
            case 3 -> "梅花";
            case 4 -> "方片";
            default -> "未知";
        };
    }

    public static int sideRankIdx(int rank) {
        return switch (rank) {
            case 5 -> 0;
            case 6 -> 1;
            case 8 -> 2;
            case 9 -> 3;
            case 10 -> 4;
            case 11 -> 5;
            case 12 -> 6;
            case 13 -> 7;
            case 14 -> 8;
            default -> throw new IllegalArgumentException("not side rank: " + rank);
        };
    }
}
