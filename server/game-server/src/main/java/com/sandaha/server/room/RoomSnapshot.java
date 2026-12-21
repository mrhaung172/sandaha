package com.sandaha.server.room;

import com.sandaha.common.GameEngine;

import java.util.ArrayList;
import java.util.List;

public class RoomSnapshot {
    public String roomId;
    public String roomCode;
    public String ruleProfileId = "hunan_standard";
    public String gameType = "sandaha";
    public boolean redBlack = true;
    public String status;
    public long ownerUserId;
    public int ownerSeat;
    public int baseStake = 10;
    public boolean fillAi = true;
    public int roundNo;
    public int firstBidSeat;
    public List<SeatSnapshot> seats = new ArrayList<>();
    public GameEngine game;
    public long deadline;
    public int eventSeq;
    public long roundStartedAt;
    public long savedAt;

    public static class SeatSnapshot {
        public int seat;
        public long userId;
        public String nickname;
        public boolean robot;
        public String aiLevel;
        public int score;
        public boolean ready;
    }
}
