package com.sandaha.common;

public record Card(int id, Suit suit, int rank, int copy) {
    public boolean isJoker() { return suit == Suit.JOKER; }

    public String rankLabel() {
        return switch (rank) {
            case 11 -> "J";
            case 12 -> "Q";
            case 13 -> "K";
            case 14 -> "A";
            case 15 -> "2";
            case 17 -> "7";
            case 20 -> "小王";
            case 21 -> "大王";
            default -> String.valueOf(rank);
        };
    }
}
