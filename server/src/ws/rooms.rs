use super::{App, Table, commit};
use crate::{
    now,
    room::{Changes, Room, Status},
};
use serde_json::Value;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::Arc,
    time::Duration,
};
use tokio::sync::{Mutex, Notify};

#[cfg(test)]
mod tests;

struct Entry {
    table: Table,
    code: String,
    created_at: i64,
    waiting: bool,
    active: bool,
    wake: i64,
}

// 只在房间状态变化时更新大厅展示内容，查询时直接取最新的 60 桌。
pub(super) struct Listing {
    summary: Arc<Value>,
    owner: String,
    id: String,
}

impl Listing {
    pub(super) fn from_room(r: &Room) -> Option<Self> {
        if r.status != Status::Waiting || !r.online() || r.seats.iter().any(|s| s.robot) {
            return None;
        }
        let summary = r.summary();
        Some(Self {
            owner: summary["owner"].as_str().unwrap_or("").to_lowercase(),
            id: r.room_id.to_lowercase(),
            summary: Arc::new(summary),
        })
    }
}

#[derive(Default)]
pub(super) struct Rooms {
    entries: HashMap<String, Entry>,
    codes: HashMap<String, String>,
    lobby: BTreeMap<(Reverse<i64>, String), Listing>,
    waiting: usize,
    active: usize,
    deadlines: BTreeSet<(i64, String)>,
    wakeup: Arc<Notify>,
}

impl Rooms {
    pub(super) fn len(&self) -> usize {
        self.entries.len()
    }
    pub(super) fn waiting(&self) -> usize {
        self.waiting
    }
    pub(super) fn full(&self) -> bool {
        self.len() >= 5000 || self.active >= 2000
    }

    pub(super) fn list(&self, kind: &str, kw: &str) -> Vec<Arc<Value>> {
        self.lobby
            .values()
            .filter(|row| {
                let v = &row.summary;
                v["gameType"] == kind
                    && (kw.is_empty()
                        || row.id.contains(kw)
                        || row.owner.contains(kw)
                        || v["roomCode"].as_str().is_some_and(|code| code.contains(kw)))
            })
            .take(60)
            .map(|row| row.summary.clone())
            .collect()
    }
    pub(super) fn find(&self, name: &str) -> Option<Table> {
        let id = self.codes.get(name).map_or(name, String::as_str);
        self.entries.get(id).map(|entry| entry.table.clone())
    }
    pub(super) fn insert(&mut self, r: Room) -> Table {
        let id = r.room_id.clone();
        let wake = r.next_wake();
        let code = r.room_code.clone();
        let created_at = r.created_at;
        let waiting = r.status == Status::Waiting;
        self.waiting += usize::from(waiting);
        let active = r.active();
        self.active += usize::from(active);
        self.codes.insert(code.clone(), id.clone());
        if let Some(listing) = Listing::from_room(&r) {
            self.lobby
                .insert((Reverse(created_at), id.clone()), listing);
        }
        let table = Arc::new(Mutex::new(r));
        self.entries.insert(
            id.clone(),
            Entry {
                table: table.clone(),
                code,
                created_at,
                waiting,
                active,
                wake: i64::MAX,
            },
        );
        self.schedule(&id, wake);
        table
    }
    pub(super) fn update(&mut self, r: &Room, listing: Option<Listing>) {
        let entry = self.entries.get_mut(&r.room_id).unwrap();
        if entry.active != r.active() {
            self.active = self.active - usize::from(entry.active) + usize::from(r.active());
            entry.active = r.active();
        }
        if entry.waiting {
            let key = (Reverse(entry.created_at), r.room_id.clone());
            if let Some(listing) = listing {
                self.lobby.insert(key, listing);
            } else {
                self.lobby.remove(&key);
            }
            if r.status != Status::Waiting {
                entry.waiting = false;
                self.waiting -= 1;
            }
        }
        self.schedule(&r.room_id, r.next_wake());
    }
    pub(super) fn remove(&mut self, id: &str) {
        let Some(entry) = self.entries.remove(id) else {
            return;
        };
        self.active -= usize::from(entry.active);
        if self
            .codes
            .get(&entry.code)
            .is_some_and(|current| current == id)
        {
            self.codes.remove(&entry.code);
        }
        if entry.waiting {
            self.waiting -= 1;
            self.lobby
                .remove(&(Reverse(entry.created_at), id.to_owned()));
        }
        self.deadlines.remove(&(entry.wake, id.to_owned()));
    }

    // 每桌至多一个唤醒时间。在线玩家的提醒倒计时不触发服务端自动出牌。
    fn schedule(&mut self, id: &str, at: i64) {
        let entry = self.entries.get_mut(id).unwrap();
        if entry.wake == at {
            return;
        }
        if entry.wake != i64::MAX {
            self.deadlines.remove(&(entry.wake, id.to_owned()));
        }
        entry.wake = at;
        if at != i64::MAX {
            let earlier = self.deadlines.first().is_none_or(|(t, _)| at < *t);
            self.deadlines.insert((at, id.to_owned()));
            if earlier {
                self.wakeup.notify_one();
            }
        }
    }

    fn next(&mut self, time: i64) -> Wake {
        let Some(&(at, _)) = self.deadlines.first() else {
            return Wake::Idle;
        };
        if at > time {
            return Wake::Wait(Duration::from_millis((at - time) as u64));
        }
        let (_, id) = self.deadlines.pop_first().unwrap();
        let entry = self.entries.get_mut(&id).unwrap();
        entry.wake = i64::MAX;
        Wake::Due(entry.table.clone())
    }
}

enum Wake {
    Idle,
    Wait(Duration),
    Due(Table),
}

pub async fn timers(app: App) {
    let wakeup = app.hub.rooms.lock().unwrap().wakeup.clone();
    loop {
        let next = app.hub.rooms.lock().unwrap().next(now());
        match next {
            Wake::Idle => wakeup.notified().await,
            Wake::Wait(duration) => tokio::select! {
                _=tokio::time::sleep(duration)=>{},
                _=wakeup.notified()=>{},
            },
            Wake::Due(table) => {
                tokio::spawn(tick(app.clone(), table));
            }
        }
    }
}

async fn tick(app: App, table: Table) {
    let mut current = table.lock().await;
    if current.status == Status::Aborted || current.next_wake() > now() {
        return;
    }
    if !current.active() {
        // 已结束的房间只从内存过期，数据库保留 FINISHED 和战绩。
        current.status = Status::Aborted;
        app.hub.remove(&current);
        return;
    }
    let mut out = Changes::default();
    app.hub.metrics.timer_lag.record(Duration::from_millis(
        (now() - current.next_wake()).max(0) as u64
    ));
    let mut next = current.clone();
    let started = std::time::Instant::now();
    let step = next.tick(&mut out);
    app.hub.metrics.timer_action.record(started.elapsed());
    let result = match step {
        Ok(()) => commit(&app, &mut current, next, out).await,
        Err(err) => Err(err),
    };
    if let Err((_, msg)) = result {
        eprintln!("[timer] {} {msg}", current.room_id);
        app.hub
            .rooms
            .lock()
            .unwrap()
            .schedule(&current.room_id, now() + 1000);
    }
}
