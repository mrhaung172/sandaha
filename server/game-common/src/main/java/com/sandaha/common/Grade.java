package com.sandaha.common;

public enum Grade {
    XIAN_DA_GUANG("闲家大光", 3, true),
    XIAN_XIAO_GUANG("闲家小光", 2, true),
    XIAN_DOWN_ZHUANG("闲家垮庄", 1, true),
    ZHUANG_DA_GUANG("庄家大光", 3, false),
    ZHUANG_XIAO_GUANG("庄家小光", 2, false),
    ZHUANG_PASS("庄家过庄", 1, false);

    public final String label;
    public final int multiplier;
    public final boolean xianWin;

    Grade(String label, int multiplier, boolean xianWin) {
        this.label = label;
        this.multiplier = multiplier;
        this.xianWin = xianWin;
    }
}
