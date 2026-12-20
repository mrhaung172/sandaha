package com.sandaha.common;

import java.util.ArrayList;
import java.util.List;

public class TrickPlay {
    public int seat;
    public List<Integer> cardIds = new ArrayList<>();
    public int kind;
    public Pattern pattern;

    public TrickPlay() {}

    public TrickPlay(int seat, List<Integer> cardIds, int kind, Pattern pattern) {
        this.seat = seat;
        this.cardIds = cardIds;
        this.kind = kind;
        this.pattern = pattern;
    }
}
