use crate::{
    App,
    db::{self, User},
    game::Rule,
    http, now,
    room::{Changes, Room, Status, int},
};
use axum::{
    extract::{
        State,
        ws::{Message, Utf8Bytes, WebSocket, WebSocketUpgrade},
    },
    http::HeaderMap,
    response::Response,
};
use futures_util::SinkExt;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex as SyncMutex, RwLock, atomic::Ordering::Relaxed},
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, mpsc};

#[cfg(test)]
mod bench;
mod metrics;
use metrics::Metrics;
mod rooms;
#[cfg(test)]
mod tests;
pub use rooms::timers;
use rooms::{Listing, Rooms};

type Frame = (i32, Utf8Bytes);
type Sender = mpsc::Sender<Frame>;
type Table = Arc<Mutex<Room>>;
struct Session {
    tx: Sender,
    room: String,
    phz_delta: bool,
}
#[derive(Default)]
pub struct Hub {
    rooms: SyncMutex<Rooms>,
    sessions: RwLock<HashMap<i64, Session>>,
    recovered: usize,
    metrics: Metrics,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Envelope<'a> {
    v: u8,
    cmd: i32,
    seq: i32,
    room_id: &'a str,
    ts: i64,
    data: &'a Value,
}

fn encode(cmd: i32, id: &str, data: &Value) -> Frame {
    let message = Envelope {
        v: 1,
        cmd,
        seq: 0,
        room_id: id,
        ts: now(),
        data,
    };
    (cmd, serde_json::to_string(&message).unwrap().into())
}

impl Hub {
    pub fn load(rooms: Vec<Room>) -> Self {
        let mut hub = Self {
            recovered: rooms.len(),
            ..Self::default()
        };
        for room in rooms {
            hub.rooms.get_mut().unwrap().insert(room);
        }
        hub
    }

    pub fn health(&self, pool: &deadpool_postgres::Pool) -> Value {
        let (count, waiting) = {
            let rooms = self.rooms.lock().unwrap();
            (rooms.len(), rooms.waiting())
        };
        let mut v = self.metrics.health(pool);
        v["ok"] = json!(true);
        v["ready"] = json!(true);
        v["recoveredRooms"] = json!(self.recovered);
        v["rooms"] = json!(count);
        v["waitingRooms"] = json!(waiting);
        v["online"] = json!(self.sessions.read().unwrap().len());
        v["ts"] = json!(now());
        v
    }

    pub fn list(&self, kind: &str, kw: &str) -> Vec<Arc<Value>> {
        self.rooms.lock().unwrap().list(kind, kw)
    }

    fn find(&self, id: &str) -> Option<Table> {
        self.rooms.lock().unwrap().find(id)
    }

    fn queue(&self, tx: &Sender, frame: Frame) {
        if tx.try_send(frame).is_err() {
            self.metrics.dropped.fetch_add(1, Relaxed);
        }
    }

    fn send(&self, tx: &Sender, cmd: i32, id: &str, data: &Value) {
        self.queue(tx, encode(cmd, id, data));
    }

    fn remove(&self, r: &Room) {
        self.rooms.lock().unwrap().remove(&r.room_id);
        let mut sessions = self.sessions.write().unwrap();
        for s in &r.seats {
            if let Some(peer) = sessions.get_mut(&s.user_id)
                && peer.room == r.room_id
            {
                peer.room.clear();
            }
        }
    }

    // 先复制绑定在本桌的发送端，释放会话表读锁后再编码和投递。
    fn publish(&self, previous: &Room, r: &Room, out: Changes) {
        let targets: [Option<(Sender, bool)>; 4] = {
            let sessions = self.sessions.read().unwrap();
            let mut peers = [const { None }; 4];
            for s in &r.seats {
                if let Some(peer) = sessions.get(&s.user_id)
                    && peer.room == r.room_id
                {
                    peers[s.seat] = Some((peer.tx.clone(), peer.phz_delta));
                }
            }
            peers
        };
        for (uid, cmd, data) in out.messages {
            if cmd == 2006 {
                // 被移出的玩家已不在座位列表里。
                let tx = self
                    .sessions
                    .write()
                    .unwrap()
                    .get_mut(&uid)
                    .filter(|p| p.room == r.room_id)
                    .map(|p| {
                        p.room.clear();
                        p.tx.clone()
                    });
                if let Some(tx) = tx {
                    self.send(&tx, cmd, &r.room_id, &data);
                }
            } else if uid == 0 {
                let frame = encode(cmd, &r.room_id, &data);
                for (tx, _) in targets.iter().flatten() {
                    self.queue(tx, frame.clone());
                }
            } else if let Some(s) = r.seat(uid)
                && let Some((tx, _)) = &targets[s]
            {
                self.send(tx, cmd, &r.room_id, &data);
            }
        }
        if out.phz_update {
            for (s, target) in targets.iter().enumerate() {
                if let Some((tx, delta)) = target
                    && r.seats[s].online
                {
                    if *delta {
                        self.send(tx, 2041, &r.room_id, &r.phz_delta(previous, s));
                    } else {
                        self.send(tx, 2040, &r.room_id, &r.snapshot(s));
                    }
                }
            }
        }
        if r.status == Status::Aborted {
            self.remove(r);
        } else {
            let listing = Listing::from_room(r);
            self.rooms.lock().unwrap().update(r, listing);
        }
    }
}
// 每桌单独串行化。连接表只在查询、绑定和投递消息时加锁，数据库操作不占用大厅锁。
async fn commit(app: &App, current: &mut Room, mut r: Room, out: Changes) -> Rule {
    if out.checkpoint
        || !out.events.is_empty()
        || (r.status == Status::Aborted && current.round_no > 0)
    {
        let metrics = &app.hub.metrics;
        metrics.pending.fetch_add(1, Relaxed);
        let start = Instant::now();
        let result = db::save(&app.pool, &mut r, &out).await;
        metrics.persistence.record(start.elapsed());
        metrics.pending.fetch_sub(1, Relaxed);
        if let Err(e) = result {
            metrics.errors.fetch_add(1, Relaxed);
            eprintln!("[persist] {} {e:#}", r.room_id);
            return Err((50000, "保存对局失败，请重试"));
        }
        metrics.events.fetch_add(out.events.len() as u64, Relaxed);
    }
    app.hub.publish(current, &r, out);
    *current = r;
    Ok(())
}
pub async fn upgrade(State(app): State<App>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    let token = http::cookie(&headers, "sd_token").to_string();
    ws.read_buffer_size(4096)
        .write_buffer_size(8192)
        .max_message_size(65536)
        .on_upgrade(move |socket| serve(socket, app, token))
}
async fn leave(app: &App, uid: i64, id: &str, detach: bool) -> Rule {
    let table = app.hub.find(id);
    if let Some(table) = table {
        let mut current = table.lock().await;
        let mut r = current.clone();
        let mut out = Changes::default();
        r.leave(uid, detach, &mut out);
        commit(app, &mut current, r, out).await?;
    }
    if let Some(peer) = app.hub.sessions.write().unwrap().get_mut(&uid)
        && peer.room == id
    {
        peer.room.clear();
    }
    Ok(())
}
async fn login(
    app: &App,
    tx: &Sender,
    seq: i32,
    d: &Value,
    cookie: &str,
    previous: Option<&User>,
) -> Rule<User> {
    let token = d["token"]
        .as_str()
        .filter(|t| !t.is_empty())
        .unwrap_or(cookie);
    let user = http::authenticated(app, token)
        .await
        .map_err(|e| {
            eprintln!("[login] {e:#}");
            (50000, "服务器内部错误")
        })?
        .ok_or((10001, "请先登录"))?;
    let uid = user.id;
    if previous.is_some_and(|u| u.id != uid) {
        return Err((10001, "请重新连接"));
    }
    let resume = d["resumeRoomId"].as_str().unwrap_or("");
    let old = {
        let mut sessions = app.hub.sessions.write().unwrap();
        if !sessions.contains_key(&uid) && sessions.len() >= 10000 {
            return Err((10006, "在线人数已达上限，请稍后重试"));
        }
        let mut old = String::new();
        let session = sessions.entry(uid).or_insert_with(|| Session {
            tx: tx.clone(),
            room: String::new(),
            phz_delta: false,
        });
        session.phz_delta = d["phzDelta"] == true;
        if !session.tx.same_channel(tx) {
            app.hub.send(
                &session.tx,
                2100,
                "",
                &json!({"reason":"账号在其他地方登录"}),
            );
            session.tx = tx.clone();
            old = std::mem::take(&mut session.room);
        }
        old
    };
    if !old.is_empty() && old != resume {
        leave(app, uid, &old, true).await?;
    }
    let mut reply = json!({"reqSeq":seq,"token":app.auth.issue(Some(uid)),"userId":uid,"nickname":user.nickname,"coin":user.coin});
    if !resume.is_empty() {
        reply["resumed"] = json!(false);
    }
    if let Some(table) = app.hub.find(resume) {
        let mut current = table.lock().await;
        if current.seat(uid).is_some() && current.status != Status::Aborted {
            let mut r = current.clone();
            let mut out = Changes::default();
            r.connect(uid, &mut out)?;
            if let Some(peer) = app.hub.sessions.write().unwrap().get_mut(&uid) {
                peer.room = r.room_id.clone();
            }
            reply["resumed"] = json!(true);
            app.hub.send(tx, 1001, "", &reply);
            commit(app, &mut current, r, out).await?;
            return Ok(user);
        }
    }
    app.hub.send(tx, 1001, "", &reply);
    Ok(user)
}
async fn command(app: &App, u: &User, tx: &Sender, msg: &Value, cmd: i32) -> Rule {
    let uid = u.id;
    let d = &msg["data"];
    let old = {
        app.hub
            .sessions
            .read()
            .unwrap()
            .get(&uid)
            .filter(|p| p.tx.same_channel(tx))
            .ok_or((10001, "未登录"))?
            .room
            .clone()
    };
    let id = d["roomId"]
        .as_str()
        .or_else(|| msg["roomId"].as_str())
        .unwrap_or("");
    let code = d["roomCode"]
        .as_str()
        .or_else(|| d["code"].as_str())
        .unwrap_or(id)
        .trim();
    let name = if matches!(cmd, 1003 | 1013) {
        code
    } else if old.is_empty() {
        id
    } else {
        &old
    };
    if matches!(cmd, 1005 | 1012) {
        return leave(app, uid, name, cmd == 1012).await;
    }
    let new = if cmd == 1002 {
        Some(Room::new(d)?)
    } else {
        None
    };
    if matches!(cmd, 1002 | 1003) && !old.is_empty() {
        let prev = app.hub.find(&old);
        if let Some(table) = prev {
            let r = table.lock().await;
            if cmd == 1002 || (r.room_id != code && r.room_code != code) {
                if r.active() {
                    return Err((20005, "你正在对局中，请先结束或退出当前对局"));
                }
                drop(r);
                leave(app, uid, &old, false).await?;
            }
        }
    }
    let table = {
        let mut rooms = app.hub.rooms.lock().unwrap();
        if let Some(mut r) = new {
            if rooms.full() {
                return Err((20007, "服务器房间数已达上限，请稍后再试"));
            }
            loop {
                r.room_code = rand::random_range(100000..1000000).to_string();
                if rooms.find(&r.room_code).is_none() {
                    break;
                }
            }
            rooms.insert(r)
        } else {
            rooms.find(name).ok_or((20001, "房间不存在或已解散"))?
        }
    };
    let waiting = Instant::now();
    let mut current = table.lock().await;
    app.hub.metrics.room_wait.record(waiting.elapsed());
    if current.status == Status::Aborted {
        return Err((20001, "房间不存在或已解散"));
    }
    let mut r = current.clone();
    let mut out = Changes::default();
    if matches!(cmd, 1002 | 1003) {
        r.join(uid, &u.nickname)?;
        let solo = cmd == 1002 && d["solo"] == true;
        if solo {
            for nick in ["AI·湘妹", "AI·老倌", "AI·满哥"] {
                r.join(0, nick)?;
            }
        }
        r.connect(uid, &mut out)?;
        if solo {
            r.start(&mut out);
        }
    } else if cmd == 1009 && old.is_empty() {
        r.connect(uid, &mut out)?;
    } else {
        r.command(uid, cmd, d, &mut out)?;
    }
    if matches!(cmd, 1002 | 1003 | 1009) {
        let mut sessions = app.hub.sessions.write().unwrap();
        let peer = sessions
            .get_mut(&uid)
            .filter(|p| p.tx.same_channel(tx))
            .ok_or((10001, "未登录"))?;
        peer.room = r.room_id.clone();
    }
    let result = commit(app, &mut current, r, out).await;
    if result.is_err() && cmd == 1002 {
        app.hub.rooms.lock().unwrap().remove(&current.room_id);
        if let Some(peer) = app.hub.sessions.write().unwrap().get_mut(&uid) {
            peer.room.clear();
        }
    }
    result
}
// 只合并已经排队的帧，不等下一条消息。保留帧顺序，写完一次性刷新。
async fn write_batch(
    socket: &mut WebSocket,
    frames: &mut Vec<Frame>,
    metrics: &Metrics,
) -> Result<bool, axum::Error> {
    let mut bytes = 0;
    let mut sent = 0;
    let mut kicked = false;
    for (cmd, text) in frames.drain(..) {
        bytes += text.len() as u64;
        socket.feed(Message::Text(text)).await?;
        sent += 1;
        if cmd == 2100 {
            kicked = true;
            break;
        }
    }
    socket.flush().await?;
    metrics.sent.fetch_add(sent, Relaxed);
    metrics.bytes.fetch_add(bytes, Relaxed);
    Ok(kicked)
}
async fn serve(mut socket: WebSocket, app: App, cookie: String) {
    let metrics = &app.hub.metrics;
    metrics.active.fetch_add(1, Relaxed);
    let (tx, mut rx) = mpsc::channel::<Frame>(128);
    let mut batch = Vec::new();
    let mut user: Option<User> = None;
    loop {
        let frame = tokio::select! {
            biased;
            _ = rx.recv_many(&mut batch, 128) => {
                match tokio::time::timeout(Duration::from_secs(5),write_batch(&mut socket,&mut batch,metrics)).await{
                    Ok(Ok(true)) => break,
                    Ok(Ok(false)) => continue,
                    _ => {
                        metrics.write_errors.fetch_add(1,Relaxed);
                        break;
                    }
                }
            }
            frame = socket.recv() => frame,
        };
        let text = match frame {
            Some(Ok(Message::Text(t))) => t,
            Some(Ok(Message::Close(_))) => {
                // tungstenite 在下一次轮询时发出关闭应答。
                let _ = socket.recv().await;
                break;
            }
            None | Some(Err(_)) => break,
            _ => continue,
        };
        metrics.received.fetch_add(1, Relaxed);
        let start = Instant::now();
        let Ok(msg) = serde_json::from_str::<Value>(&text) else {
            metrics.rejected.fetch_add(1, Relaxed);
            app.hub.send(
                &tx,
                9001,
                "",
                &json!({"code":10003,"reqSeq":0,"msg":"消息格式错误"}),
            );
            continue;
        };
        let cmd = int(&msg, "cmd", 0);
        let seq = int(&msg, "seq", 0);
        let result = match cmd {
            9000 => {
                let id = msg["roomId"].as_str().unwrap_or("");
                app.hub.send(
                    &tx,
                    9002,
                    id,
                    &json!({"serverTs":now(),"clientTs":msg["data"]["clientTs"]}),
                );
                continue;
            }
            1001 => login(&app, &tx, seq, &msg["data"], &cookie, user.as_ref())
                .await
                .map(|u| user = Some(u)),
            _ => {
                if let Some(u) = &user {
                    command(&app, u, &tx, &msg, cmd).await
                } else {
                    Err((10001, "未登录"))
                }
            }
        };
        let elapsed = start.elapsed();
        if cmd == 1001 {
            metrics.login.record(elapsed);
        } else {
            metrics.command.record(elapsed);
        }
        if elapsed >= Duration::from_millis(100) {
            metrics.slow.fetch_add(1, Relaxed);
            eprintln!("[slow] cmd={cmd} elapsed_us={}", elapsed.as_micros());
        }
        if result.is_err() {
            metrics.rejected.fetch_add(1, Relaxed);
        }
        match result {
            Err((code, msg)) => {
                app.hub
                    .send(&tx, 9001, "", &json!({"code":code,"msg":msg,"reqSeq":seq}))
            }
            Ok(()) if cmd != 1001 => app
                .hub
                .send(&tx, 1000, "", &json!({"reqSeq":seq,"ok":true})),
            _ => {}
        }
    }
    metrics.active.fetch_sub(1, Relaxed);
    if let Some(user) = user {
        let uid = user.id;
        let old = {
            let mut sessions = app.hub.sessions.write().unwrap();
            if sessions.get(&uid).is_some_and(|p| p.tx.same_channel(&tx)) {
                sessions.remove(&uid)
            } else {
                None
            }
        };
        if let Some(peer) = old
            && !peer.room.is_empty()
        {
            let _ = leave(&app, uid, &peer.room, true).await;
        }
    }
}
