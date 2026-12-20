package com.sandaha.common;

import java.util.List;

public class SettlementResult {
    public String grade;
    public String gradeLabel;
    public boolean xianWin;
    public int xianScore;
    public int bidScore;
    public int delta;
    public int undercutMult;
    public int bottomPoints;
    public int trickPoints;
    public int baseStake;
    public List<Integer> bottomCards; // 仅在抠底时公开
    public boolean surrender;
    public boolean earlyFinish;   // 已锁定大光，提前结束
    public boolean dealerStayed;
    public int dealerSeat;
    public int nextFirstBidSeat;
    public int[] perSeatDelta = new int[4];
}
