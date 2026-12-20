package com.sandaha.server.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.sandaha")
public class AppProperties {
    private String authSecret = "sandaha-dev-secret";
    private int maxActiveRooms = 2000;
    private int maxOnlineSessions = 10000;
    private Timers timers = new Timers();
    private Persist persist = new Persist();
    private Recovery recovery = new Recovery();
    private Gate gate = new Gate();

    public static class Gate {
        private boolean enabled = true;
        private String password = "9527666";
        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public String getPassword() { return password; }
        public void setPassword(String password) { this.password = password; }
    }

    public static class Timers {
        private int bidSec = 20;
        private int declareSec = 30;
        private int burySec = 30;
        private int playSec = 25;
        public int getBidSec() { return bidSec; }
        public void setBidSec(int bidSec) { this.bidSec = bidSec; }
        public int getDeclareSec() { return declareSec; }
        public void setDeclareSec(int declareSec) { this.declareSec = declareSec; }
        public int getBurySec() { return burySec; }
        public void setBurySec(int burySec) { this.burySec = burySec; }
        public int getPlaySec() { return playSec; }
        public void setPlaySec(int playSec) { this.playSec = playSec; }
    }

    public static class Persist {
        private int flushMs = 50;
        private int batchSize = 100;
        private int queueMax = 5000;
        private String ackMode = "ENQUEUE";
        public int getFlushMs() { return flushMs; }
        public void setFlushMs(int flushMs) { this.flushMs = flushMs; }
        public int getBatchSize() { return batchSize; }
        public void setBatchSize(int batchSize) { this.batchSize = batchSize; }
        public int getQueueMax() { return queueMax; }
        public void setQueueMax(int queueMax) { this.queueMax = queueMax; }
        public String getAckMode() { return ackMode; }
        public void setAckMode(String ackMode) { this.ackMode = ackMode; }
    }

    public static class Recovery {
        private int offlineGraceSec = 300;
        public int getOfflineGraceSec() { return offlineGraceSec; }
        public void setOfflineGraceSec(int offlineGraceSec) { this.offlineGraceSec = offlineGraceSec; }
    }

    public String getAuthSecret() { return authSecret; }
    public void setAuthSecret(String authSecret) { this.authSecret = authSecret; }
    public int getMaxActiveRooms() { return maxActiveRooms; }
    public void setMaxActiveRooms(int maxActiveRooms) { this.maxActiveRooms = maxActiveRooms; }
    public int getMaxOnlineSessions() { return maxOnlineSessions; }
    public void setMaxOnlineSessions(int maxOnlineSessions) { this.maxOnlineSessions = maxOnlineSessions; }
    public Timers getTimers() { return timers; }
    public void setTimers(Timers timers) { this.timers = timers; }
    public Persist getPersist() { return persist; }
    public void setPersist(Persist persist) { this.persist = persist; }
    public Recovery getRecovery() { return recovery; }
    public void setRecovery(Recovery recovery) { this.recovery = recovery; }
    public Gate getGate() { return gate; }
    public void setGate(Gate gate) { this.gate = gate; }
}
