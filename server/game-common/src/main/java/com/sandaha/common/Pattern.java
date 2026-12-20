package com.sandaha.common;

import java.util.ArrayList;
import java.util.List;

/** 牌型结构描述。 */
public class Pattern {
    public int group;                       // 0 = 主牌门, 1..4 = 具体副花色门
    public int cards;                       // 总张数
    public List<Integer> tractorLengths = new ArrayList<>(); // 拖拉机各段长度（降序）
    public int tractorPairs;                // 拖拉机中的总对数
    public int pairs;                       // 独立对子数（不含拖拉机）
    public int singles;                     // 散单数
    public boolean isThrow;                 // 是否甩牌
    public List<Integer> levelsDesc = new ArrayList<>();     // 所有牌的等级索引（降序，用于同结构比大小）

    public Pattern() {}

    public int totalPairs() {
        return tractorPairs + pairs;
    }

    public String typeLabel() {
        if (cards == 1) return "单张";
        if (!isThrow && tractorPairs == 0 && pairs == 1 && singles == 0) return "对子";
        if (!isThrow && tractorLengths.size() == 1 && pairs == 0 && singles == 0) return tractorLengths.get(0) + "连对";
        if (isThrow) return "甩牌";
        return "组合";
    }

    /**
     * 同门/同张数牌型比较强度：先比拖拉机对数，再比独立对子数，再逐张比最大等级。
     * @return >0 表示 a 强于 b
     */
    public static int compareStrength(Pattern a, Pattern b) {
        if (a.tractorPairs != b.tractorPairs) return Integer.compare(a.tractorPairs, b.tractorPairs);
        if (a.pairs != b.pairs) return Integer.compare(a.pairs, b.pairs);
        int n = Math.min(a.levelsDesc.size(), b.levelsDesc.size());
        for (int i = 0; i < n; i++) {
            int c = Integer.compare(a.levelsDesc.get(i), b.levelsDesc.get(i));
            if (c != 0) return c;
        }
        return Integer.compare(a.cards, b.cards);
    }
}
