package com.sandaha.server.ws;

public final class Protocol {
    private Protocol() {}

    // C -> S
    public static final int LOGIN = 1001;
    public static final int CREATE_ROOM = 1002;
    public static final int JOIN_ROOM = 1003;
    public static final int READY = 1004;
    public static final int LEAVE_ROOM = 1005;
    public static final int KICK_PLAYER = 1006;
    public static final int DISSOLVE_ROOM = 1007;
    public static final int START_GAME = 1008;
    public static final int GET_SNAPSHOT = 1009;
    public static final int DETACH_ROOM = 1012; // 暂离：解绑当前连接但保留房间/对局，供大厅“继续对局”
    public static final int DELETE_ROOM = 1013; // 删除/解散等待或已结束的房间（按房间号，房主可操作）
    public static final int NEXT_ROUND = 1015; // 小结时确认提前开下一局

    public static final int BID = 1101;
    public static final int DECLARE_TRUMP = 1102;
    public static final int BURY_CARDS = 1103;
    public static final int PLAY_CARDS = 1104;
    public static final int SURRENDER = 1105;
    public static final int TRUSTEE = 1106;
    public static final int CALL_BIG = 1107;
    public static final int PAOHUZI_ACTION = 1110;

    public static final int PING = 9000;

    // S -> C
    public static final int ACK = 1000;
    public static final int LOGIN_OK = 1001;
    public static final int ROOM_STATE = 2001;
    public static final int PLAYER_JOINED = 2002;
    public static final int PLAYER_LEFT = 2003;
    public static final int PLAYER_READY = 2004;
    public static final int ROOM_DISSOLVED = 2005;
    public static final int ROOM_KICKED = 2006;

    public static final int GAME_START = 2010;
    public static final int DEAL = 2011;
    public static final int BID_TURN = 2012;
    public static final int BID_RESULT = 2013;
    public static final int DEALER_DECIDED = 2014;
    public static final int BOTTOM_TAKEN = 2015;
    public static final int TRUMP_DECLARED = 2016;
    public static final int BOTTOM_BURIED = 2017;
    public static final int SURRENDER_ACCEPTED = 2018;

    public static final int PLAY_TURN = 2020;
    public static final int CARD_PLAYED = 2021;
    public static final int TRICK_RESULT = 2022;
    public static final int TRUSTEE_STATE = 2023;
    public static final int UNDERCUT_REVEAL = 2024;
    public static final int LEGAL_HINT = 2025;
    public static final int TURN_DEADLINE = 2026; // 回合计时更新（重连/取消托管后重置）
    public static final int BIG_CALLED = 2027; // 仅同桌闲家收到
    public static final int GAME_OVER = 2030;
    public static final int GAME_SNAPSHOT = 2040;

    public static final int KICKED = 2100;
    public static final int ERROR = 9001;
    public static final int PONG = 9002;
}
