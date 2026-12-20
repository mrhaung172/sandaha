package com.sandaha.common;

import java.util.ArrayList;
import java.util.List;

public class PlayOutcome {
    public List<Integer> actualCards = new ArrayList<>();
    public Pattern pattern;
    public int kind;
    public boolean downgraded;
    public boolean trickCompleted;
    public boolean gameFinished;
    public TrickHistory completedTrick;
    public int winnerSeat = -1;
}
