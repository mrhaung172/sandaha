package com.sandaha.server.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.security.SecureRandom;
import java.util.Base64;

@ConfigurationProperties(prefix = "app.sandaha")
public class AppProperties {
    private static final String INSECURE_DEFAULT_SECRET = "sandaha-dev-secret";
    private String authSecret = "";
    private volatile String generatedSecret;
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
        private int bidSec = 60;
        private int declareSec = 60;
        private int burySec = 90;
        private int playSec = 60;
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

    /** 未配置 AUTH_SECRET（或仍为已知默认值）时生成随机密钥，防止用公开默认密钥伪造门禁/登录 Cookie。 */
    public String getAuthSecret() {
        String s = authSecret;
        if (s != null && !s.isBlank() && !INSECURE_DEFAULT_SECRET.equals(s)) return s;
        String g = generatedSecret;
        if (g == null) {
            synchronized (this) {
                if (generatedSecret == null) {
                    byte[] b = new byte[32];
                    new SecureRandom().nextBytes(b);
                    generatedSecret = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
                    System.err.println("[security] AUTH_SECRET 未配置或为默认值，已生成随机临时密钥：" +
                            "重启后登录/门禁 Cookie 会失效；请设置 AUTH_SECRET 环境变量以固定密钥。");
                }
                g = generatedSecret;
            }
        }
        return g;
    }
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
