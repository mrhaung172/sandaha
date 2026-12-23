use deadpool_postgres::Pool;
use serde_json::{Value, json};
use std::{
    sync::atomic::{AtomicU64, Ordering::Relaxed},
    time::Duration,
};

// 固定内存的累计时延直方图，分位数取所在桶上界。最后一个桶报告实测最大值。
const BUCKETS: [u64; 21] = [
    10,
    25,
    50,
    100,
    200,
    300,
    500,
    750,
    1000,
    1500,
    2000,
    3000,
    5000,
    10000,
    20000,
    50000,
    100000,
    200000,
    500000,
    1000000,
    u64::MAX,
];

#[derive(Default)]
pub(super) struct Latency {
    bins: [AtomicU64; BUCKETS.len()],
    total: AtomicU64,
    max: AtomicU64,
}
impl Latency {
    pub(super) fn record(&self, duration: Duration) {
        let us = duration.as_micros() as u64;
        let bucket = BUCKETS.partition_point(|&limit| limit < us);
        self.total.fetch_add(us, Relaxed);
        self.max.fetch_max(us, Relaxed);
        self.bins[bucket].fetch_add(1, Relaxed);
    }
    fn summary(&self) -> Value {
        let bins = self.bins.each_ref().map(|x| x.load(Relaxed));
        let n: u64 = bins.iter().sum();
        let max = self.max.load(Relaxed);
        let percentile = |p: u64| {
            let target = (n * p).div_ceil(100);
            let mut seen = 0;
            for (count, limit) in bins.iter().zip(BUCKETS) {
                seen += count;
                if seen >= target {
                    return limit.min(max);
                }
            }
            max
        };
        json!({"count":n,"avgUs":self.total.load(Relaxed)/n.max(1),"maxUs":max,
            "p50Us":percentile(50),"p95Us":percentile(95),"p99Us":percentile(99)})
    }
}

#[derive(Default)]
pub(super) struct Metrics {
    pub active: AtomicU64,
    pub events: AtomicU64,
    pub pending: AtomicU64,
    pub errors: AtomicU64,
    pub received: AtomicU64,
    pub received_bytes: AtomicU64,
    pub sent: AtomicU64,
    pub bytes: AtomicU64,
    pub dropped: AtomicU64,
    pub write_errors: AtomicU64,
    pub rejected: AtomicU64,
    pub slow: AtomicU64,
    pub command: Latency,
    pub login: Latency,
    pub persistence: Latency,
    pub room_wait: Latency,
    pub timer_action: Latency,
    pub timer_lag: Latency,
}
impl Metrics {
    pub(super) fn health(&self, pool: &Pool) -> Value {
        let db = pool.status();
        json!({
            "persistQueue":self.pending.load(Relaxed),"persistEvents":self.events.load(Relaxed),
            "persistErrors":self.errors.load(Relaxed),
            "dbPool":{"size":db.size,"max":db.max_size,"available":db.available,"waiting":db.waiting},
            "ws":{"connections":self.active.load(Relaxed),"receivedFrames":self.received.load(Relaxed),
                  "receivedBytes":self.received_bytes.load(Relaxed),
                  "sentFrames":self.sent.load(Relaxed),"sentBytes":self.bytes.load(Relaxed),
                  "droppedFrames":self.dropped.load(Relaxed),"writeErrors":self.write_errors.load(Relaxed),
                  "rejected":self.rejected.load(Relaxed),"slowCommands":self.slow.load(Relaxed)},
            "latency":{"command":self.command.summary(),"login":self.login.summary(),
                "persist":self.persistence.summary(),"roomWait":self.room_wait.summary(),
                "timerAction":self.timer_action.summary(),"timerLag":self.timer_lag.summary()}
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn latency_buckets_include_boundary_and_long_tail() {
        let h = Latency::default();
        assert_eq!(h.summary()["p95Us"], 0);
        for _ in 0..95 {
            h.record(Duration::from_micros(500));
        }
        for _ in 0..4 {
            h.record(Duration::from_micros(501));
        }
        h.record(Duration::from_secs(2));
        let report = h.summary();
        assert_eq!(report["count"], 100);
        assert_eq!(report["p95Us"], 500);
        assert_eq!(report["p99Us"], 750);
        assert_eq!(report["maxUs"], 2_000_000);
    }
}
