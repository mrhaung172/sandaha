use super::*;
use crate::{Server, game::Game};
use std::time::Instant;
use tokio::task::JoinSet;

// 从托管决策到消息入队。包含事务提交，不包含客户端、网络和人为思考时间。
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "需要独立的 SANDAHA_TEST_DB_URL，会写入完整牌局和战绩"]
async fn room_throughput() -> anyhow::Result<()> {
    const TABLES: usize = 16;
    let url = std::env::var("SANDAHA_TEST_DB_URL")?;
    let pool = db::connect(&url).await?;
    let conn = pool.get().await?;
    let wal = "SELECT pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'0/0')::bigint";
    for pass in 0..=3 {
        let mut hub = Hub::default();
        let mut tables = Vec::new();
        for i in 0..TABLES {
            let phz = i % 2 == 1;
            let kind = if phz { "paohuzi" } else { "sandaha" };
            let mut r = Room::new(&json!({"gameType":kind})).unwrap();
            r.room_code = format!("{:06}", 100000 + i);
            let mut sockets = vec![];
            for s in 0..4 {
                let uid = (4 * i + s + 1) as i64;
                r.join(uid, "基准测试").unwrap();
                let (tx, rx) = Sender::channel(true);
                hub.sessions.get_mut().unwrap().insert(
                    uid,
                    Session {
                        room: r.room_id.clone(),
                        phz_delta: true,
                        tx,
                    },
                );
                sockets.push(rx);
            }
            let seed = i as i64 + 100;
            r.round_no = 1;
            r.status = Status::Playing;
            r.round_started_at = now();
            r.game = Game::deal(0, 1, r.base_stake, seed, phz.then_some(true));
            r.game.trustee = [1; 4];
            let mut deal = Changes::default();
            deal.events.push(("DEAL",json!({"seed":seed,"firstBidSeat":0,"gameType":kind,"roundNo":1,"totalRounds":8,"redBlack":true}),false));
            db::save(&pool, &mut r, &deal).await?;
            tables.push((hub.rooms.get_mut().unwrap().insert(r), sockets));
        }
        let app = Arc::new(Server {
            pool: pool.clone(),
            hub,
            auth: http::Auth::new(),
        });
        let before: i64 = conn.query_one(wal, &[]).await?.get(0);
        let start = Instant::now();
        let mut tasks = JoinSet::new();
        for (table, mut sockets) in tables {
            let app = app.clone();
            tasks.spawn(async move {
                let mut samples = Vec::new();
                let mut messages = 0;
                loop {
                    let t = Instant::now();
                    let mut current = table.lock().await;
                    let mut next = current.clone();
                    next.auto_at = 1;
                    let mut out = Changes::default();
                    next.tick(&mut out).unwrap();
                    commit(&app, &mut current, next, out).await.unwrap();
                    samples.push(t.elapsed().as_micros());
                    for rx in &mut sockets {
                        while rx.try_recv().is_ok() {
                            messages += 1;
                        }
                    }
                    if current.status != Status::Playing {
                        assert_eq!(current.status, Status::Settling);
                        assert_eq!(current.seats.iter().map(|s| s.score).sum::<i32>(), 0);
                        return (samples, messages);
                    }
                    assert!(samples.len() < 250);
                }
            });
        }
        let mut samples = Vec::new();
        let mut messages = 0;
        while let Some(task) = tasks.join_next().await {
            let (times, count) = task?;
            samples.extend(times);
            messages += count;
        }
        let seconds = start.elapsed().as_secs_f64();
        let after: i64 = conn.query_one(wal, &[]).await?.get(0);
        samples.sort_unstable();
        let n = samples.len();
        println!(
            "pass={pass} actions={n} messages={messages} actions/s={:.0} p50_us={} p95_us={} wal_bytes/action={}",
            n as f64 / seconds,
            samples[n / 2],
            samples[n * 95 / 100],
            (after - before) / n as i64
        );
    }
    Ok(())
}
