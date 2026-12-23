use crate::{
    game::Phase,
    now,
    room::{Changes, OFFLINE_RETENTION_MS, Room, Status},
};
use anyhow::{Context, Result, bail, ensure};
use deadpool_postgres::{Manager, Pool};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    env,
    io::{Read, Write},
};
use tokio_postgres::{Config, NoTls, types::ToSql};

#[cfg(test)]
mod tests;

pub async fn init() -> Result<Pool> {
    let raw =
        env::var("DB_URL").unwrap_or_else(|_| "postgresql://127.0.0.1:5432/sandaha_game".into());
    connect(&raw).await
}

pub async fn connect(raw: &str) -> Result<Pool> {
    let url = raw.strip_prefix("jdbc:").unwrap_or(raw);
    let mut url = url.to_string();
    if let Some((path, query)) = url.split_once('?') {
        let rest = query
            .split('&')
            .filter(|p| !p.starts_with("reWriteBatchedInserts="))
            .collect::<Vec<_>>()
            .join("&");
        url = if rest.is_empty() {
            path.into()
        } else {
            format!("{path}?{rest}")
        };
    }
    let mut cfg: Config = url.parse()?;
    if let Ok(user) = env::var("DB_USER") {
        cfg.user(&user);
    } else if cfg.get_user().is_none() {
        cfg.user("sandaha");
    }
    if let Ok(secret) = env::var("DB_PASSWORD") {
        cfg.password(secret);
    }
    cfg.connect_timeout(std::time::Duration::from_secs(5));
    let pool = Pool::builder(Manager::new(cfg, NoTls))
        .max_size(20)
        .build()?;
    let conn = pool.get().await?;
    conn.batch_execute(include_str!("../schema.sql")).await?;
    conn.batch_execute(r#"INSERT INTO t_rule_profile(profile_id,name,json_body) VALUES ('hunan_standard','湖南标准',
        '{"profileId":"hunan_standard","displayName":"湖南标准","version":1,
          "bid":{"start":80,"step":5,"min":5,"rounds":1,"forceBidWhenManyTrump":{"enabled":true,"trumpCount":7,"maxBid":70}},
          "trump":{"allowNoTrump":true,"noTrumpOrder":"JOKER_7_2"},
          "throwRule":{"onlyTrump":true,"dealerOnly":true,"requireAllBaofu":true,"failPolicy":"REJECT"},
          "undercut":{"requireTrump":true,"single":1,"pair":2,"tractorPerPair":2,"throw":1},
          "settleTable":"standard_v1","baseStake":10}')
        ON CONFLICT (profile_id,version) DO UPDATE SET json_body=jsonb_set(t_rule_profile.json_body,
          '{throwRule}',coalesce(t_rule_profile.json_body->'throwRule','{}'::jsonb) || (excluded.json_body->'throwRule'))
        WHERE NOT t_rule_profile.json_body @> jsonb_build_object('throwRule',excluded.json_body->'throwRule')"#).await?;
    Ok(pool)
}
#[derive(Serialize)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub nickname: String,
    pub coin: i64,
}
impl From<tokio_postgres::Row> for User {
    fn from(r: tokio_postgres::Row) -> Self {
        Self {
            id: r.get(0),
            username: r.get(1),
            nickname: r.get(2),
            coin: r.get(3),
        }
    }
}
pub async fn login(pool: &Pool, name: &str) -> Result<User> {
    let c = pool.get().await?;
    let query = c
        .prepare_cached("SELECT id,username,nickname,coin FROM t_user WHERE username=$1")
        .await?;
    if let Some(row) = c.query_opt(&query, &[&name]).await? {
        return Ok(row.into());
    }
    let insert = c
        .prepare_cached(
            "INSERT INTO t_user(username,nickname,coin) VALUES($1,$1,1000)
         ON CONFLICT(username) DO NOTHING RETURNING id,username,nickname,coin",
        )
        .await?;
    if let Some(row) = c.query_opt(&insert, &[&name]).await? {
        return Ok(row.into());
    }
    Ok(c.query_one(&query, &[&name]).await?.into())
}
pub async fn user(pool: &Pool, uid: i64) -> Result<Option<User>> {
    let conn = pool.get().await?;
    let stmt = conn
        .prepare_cached("SELECT id,username,nickname,coin FROM t_user WHERE id=$1")
        .await?;
    Ok(conn.query_opt(&stmt, &[&uid]).await?.map(User::from))
}
pub async fn scores(pool: &Pool, uid: i64) -> Result<Value> {
    let conn = pool.get().await?;
    let stmt = conn.prepare_cached(include_str!("scores.sql")).await?;
    let rows = conn.query(&stmt, &[&uid]).await?;
    let mut response = json!({"ok":true});
    response["rooms"] = Value::Array(rows.iter().map(|r| r.get(0)).collect());
    Ok(response)
}
pub fn gzip(room: &Room) -> Result<Vec<u8>> {
    // 避免 serde 为每个 JSON 字段分别调用压缩器。
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(&serde_json::to_vec(room)?)?;
    Ok(encoder.finish()?)
}

// PostgreSQL 将单条语句中的所有写入原子提交。不同路径共享前 6 个事件参数及后 4 个快照参数。
const EVENTS: &str = include_str!("events.sql");
const SNAPSHOT: &str = concat!(
    "WITH events AS (",
    include_str!("events.sql"),
    ") ",
    include_str!("snapshot.sql")
);
const SETTLE: &str = concat!(
    "WITH events AS (",
    include_str!("events.sql"),
    "), saved AS (",
    include_str!("snapshot.sql"),
    ") ",
    include_str!("settle.sql")
);
const ABORT: &str = concat!(
    "WITH events AS (",
    include_str!("events.sql"),
    "), saved AS (",
    include_str!("snapshot.sql"),
    ")
    UPDATE t_room SET status='ABORTED', finished_at=CURRENT_TIMESTAMP WHERE room_id=$2"
);
const SNAPSHOT_INTERVAL: i64 = 16;

pub async fn save(pool: &Pool, r: &mut Room, out: &Changes) -> Result<()> {
    let previous = r.event_seq;
    r.event_seq += out.events.len() as i64;
    // 仅允许 replay 已支持的事件延后写快照。阶段变化、结算和房间元数据变化立即保存。
    let checkpoint = r.status != Status::Playing
        || out.checkpoint
        || previous == 0
        || previous / SNAPSHOT_INTERVAL != r.event_seq / SNAPSHOT_INTERVAL
        || out.events.iter().any(|(kind, _, _)| {
            !matches!(
                *kind,
                "BID" | "PLAY" | "TRICK_RESULT" | "TRUSTEE" | "CALL_BIG" | "PAOHUZI_ACTION"
            )
        });
    let mut kinds = Vec::with_capacity(out.events.len());
    let mut payloads = Vec::with_capacity(out.events.len());
    let mut flags = Vec::with_capacity(out.events.len());
    for (kind, value, auto) in &out.events {
        kinds.push(*kind);
        payloads.push(serde_json::to_vec(value)?);
        flags.push(*auto);
    }
    let g = &r.game;
    let mut params: Vec<&(dyn ToSql + Sync)> = vec![
        &g.game_id,
        &r.room_id,
        &r.event_seq,
        &kinds,
        &payloads,
        &flags,
    ];
    let (state, status);
    let mut sql = EVENTS;
    if checkpoint {
        r.saved_at = now();
        state = gzip(r)?;
        status = match r.status {
            Status::Playing => "PLAYING",
            Status::Settling => "SETTLING",
            Status::Finished => "FINISHED",
            Status::Aborted => "ABORTED",
            Status::Waiting => unreachable!("等待房间没有对局快照"),
        };
        params.extend_from_slice(&[&r.room_code, &r.round_no, &status, &state]);
        sql = if r.status == Status::Aborted {
            ABORT
        } else {
            SNAPSHOT
        };
    }
    let (duration, users, names, deltas, scores);
    if out.settled {
        let result = g.settlement.as_ref().unwrap();
        duration = (r.saved_at - r.round_started_at).clamp(0, i32::MAX as i64) as i32;
        users = r.seats.iter().map(|s| s.user_id).collect::<Vec<_>>();
        names = r
            .seats
            .iter()
            .map(|s| s.nickname.as_str())
            .collect::<Vec<_>>();
        scores = r.seats.iter().map(|s| s.score).collect::<Vec<_>>();
        deltas = result.per_seat_delta.as_slice();
        params.extend_from_slice(&[
            &r.rule_profile_id,
            &r.base_stake,
            &r.owner_user_id,
            &g.dealer_seat,
            &result.surrender,
            &result.bid_score,
            &g.trump,
            &result.xian_score,
            &result.undercut_mult,
            &result.bottom_points,
            &result.grade,
            &duration,
            &users,
            &names,
            &deltas,
            &scores,
        ]);
        sql = SETTLE;
    }
    let conn = pool.get().await?;
    let stmt = conn.prepare_cached(sql).await?;
    conn.execute(&stmt, &params).await?;
    Ok(())
}
fn replay(r: &mut Room, seq: i64, kind: &str, data: Value) -> Result<()> {
    ensure!(seq == r.event_seq + 1, "对局事件不连续");
    let g = &mut r.game;
    if kind != "TRICK_RESULT" {
        let s: usize = serde_json::from_value(data["seat"].clone())?;
        ensure!(s < 4, "座位不存在");
        match kind {
            "BID" => g.bid(s, serde_json::from_value(data["score"].clone())?),
            "PLAY" => g.play(s, serde_json::from_value(data["cardIds"].clone())?),
            "TRUSTEE" => {
                g.trustee[s] = i32::from(data["auto"] == true);
                Ok(())
            }
            "CALL_BIG" => {
                if !g.big_calls.contains(&s) {
                    g.big_calls.push(s);
                }
                Ok(())
            }
            "PAOHUZI_ACTION" => g.phz_action(
                s,
                serde_json::from_value(data["step"].clone())?,
                serde_json::from_value(data["choice"].clone())?,
            ),
            _ => bail!("无法恢复事件 {kind}"),
        }
        .map_err(|(_, msg)| anyhow::anyhow!(msg))?;
    }
    r.event_seq = seq;
    Ok(())
}
pub async fn recover(pool: &Pool) -> Result<Vec<Room>> {
    let conn = pool.get().await?;
    // 服务开放连接前一次取回所有快照之后的事件，避免逐桌查询。
    let events = conn
        .query(
            "SELECT e.game_id, e.event_seq, e.event_type, e.payload
         FROM t_room_state s JOIN t_game_event e
           ON e.game_id=s.game_id AND e.event_seq>s.event_seq
         WHERE s.status='PLAYING' ORDER BY e.game_id, e.event_seq",
            &[],
        )
        .await?;
    let mut tails: HashMap<&str, Vec<_>> = HashMap::new();
    for event in &events {
        tails.entry(event.get(0)).or_default().push(event);
    }
    // 已结束房间沿用离线保留期。重启不延长历史房间占用内存的时间。
    let snapshots = conn
        .query(
            "SELECT room_id, state_blob, (extract(epoch FROM updated_at)*1000)::bigint
             FROM t_room_state
             WHERE status IN ('PLAYING','SETTLING')
                OR (status='FINISHED' AND updated_at > to_timestamp($1::bigint / 1000.0))
             ORDER BY updated_at",
            &[&(now() - OFFLINE_RETENTION_MS)],
        )
        .await?;
    drop(conn);
    let mut rooms = Vec::with_capacity(snapshots.len());
    let mut bytes = Vec::new();
    for row in snapshots {
        let id: &str = row.get(0);
        bytes.clear();
        GzDecoder::new(row.get::<_, &[u8]>(1)).read_to_end(&mut bytes)?;
        let mut r: Room =
            serde_json::from_slice(&bytes).with_context(|| format!("快照读取失败 {id}"))?;
        ensure!(
            r.room_id == id
                && r.seats.len() == 4
                && r.seats.iter().enumerate().all(|(i, s)| s.seat == i),
            "房间快照不完整 {id}"
        );
        if r.total_rounds == 0 {
            r.total_rounds = r.round_no.max(1);
        }
        if r.round_started_at == 0 {
            r.round_started_at = r.saved_at;
        }
        if r.status == Status::Playing {
            if let Some(tail) = tails.remove(r.game.game_id.as_str()) {
                for e in tail {
                    replay(
                        &mut r,
                        e.get(1),
                        e.get(2),
                        serde_json::from_slice(e.get(3))?,
                    )
                    .with_context(|| format!("恢复事件失败 {id}"))?;
                }
            }
            if r.game.phase == Phase::Finished {
                let mut out = Changes::default();
                r.settle(&mut out);
                save(pool, &mut r, &out).await?;
            } else {
                r.refresh();
            }
        }
        r.created_at = now();
        r.active_at = if r.status == Status::Finished {
            row.get(2)
        } else {
            now()
        };
        if r.active() {
            r.cleanup_at = now() + 300000;
        }
        rooms.push(r);
    }
    Ok(rooms)
}
