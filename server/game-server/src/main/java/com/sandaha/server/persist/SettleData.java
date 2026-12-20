package com.sandaha.server.persist;

import java.util.ArrayList;
import java.util.List;

public class SettleData {
    public String gameId;
    public String roomId;
    public String roomCode;
    public int roundNo;
    public int baseStake;
    public long ownerUserId;
    public boolean xianWin;
    public List<RecordData> records = new ArrayList<>();
}
