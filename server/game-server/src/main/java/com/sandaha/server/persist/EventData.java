package com.sandaha.server.persist;

public class EventData {
    public String gameId;
    public int eventSeq;
    public String roomId;
    public String eventType;
    public String payloadJson;
    public boolean auto;

    public EventData() {}

    public EventData(String gameId, int eventSeq, String roomId, String eventType, String payloadJson, boolean auto) {
        this.gameId = gameId;
        this.eventSeq = eventSeq;
        this.roomId = roomId;
        this.eventType = eventType;
        this.payloadJson = payloadJson;
        this.auto = auto;
    }
}
