package com.sandaha.server.persist;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;

public class PersistOp {
    public List<EventData> events = new ArrayList<>();
    public List<SnapshotData> snapshots = new ArrayList<>();
    public List<SettleData> settles = new ArrayList<>();
    public CompletableFuture<Void> future;

    public PersistOp() {}

    public PersistOp(EventData e, SnapshotData s, SettleData settle, boolean withFuture) {
        if (e != null) events.add(e);
        if (s != null) snapshots.add(s);
        if (settle != null) settles.add(settle);
        if (withFuture) future = new CompletableFuture<>();
    }
}
