package com.sandaha.common;

public enum Suit {
    SPADE("黑桃", "♠"),
    HEART("红桃", "♥"),
    CLUB("梅花", "♣"),
    DIAMOND("方片", "♦"),
    JOKER("王", "★");

    private final String cn;
    private final String symbol;

    Suit(String cn, String symbol) {
        this.cn = cn;
        this.symbol = symbol;
    }

    public String cn() { return cn; }
    public String symbol() { return symbol; }
}
