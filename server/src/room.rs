use crate::{
    cards::Play,
    game::{Cards, Game, Phase, Rule},
    now,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Seat {
    pub seat: usize,
    pub user_id: i64,
    pub nickname: String,
    pub robot: bool,
    pub ai_level: Option<String>,
    pub score: i32,
    pub ready: bool,
    #[serde(skip)]
    pub online: bool,
    #[serde(skip)]
    offline_at: i64,
}
#[derive(Clone, Copy, Default, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "UPPERCASE")]
pub enum Status {
    #[default]
    Waiting,
    Playing,
    Settling,
    Finished,
    Aborted,
}
use Status::*;
pub const OFFLINE_RETENTION_MS: i64 = 60 * 60 * 1000;
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Room {
    pub room_id: String,
    pub room_code: String,
    pub rule_profile_id: String,
    pub game_type: String,
    pub red_black: bool,
    pub status: Status,
    pub owner_user_id: i64,
    pub owner_seat: usize,
    pub base_stake: i32,
    pub total_rounds: i32,
    pub round_no: i32,
    pub first_bid_seat: usize,
    pub seats: Vec<Seat>,
    pub game: Game,
    pub deadline: i64,
    pub event_seq: i64,
    pub round_started_at: i64,
    pub saved_at: i64,
    #[serde(skip)]
    pub created_at: i64,
    #[serde(skip)]
    pub active_at: i64,
    #[serde(skip)]
    pub cleanup_at: i64,
    #[serde(skip)]
    pub auto_at: i64,
}
#[derive(Default)]
pub struct Changes {
    pub messages: Vec<(i64, i32, Value)>,
    pub events: Vec<(&'static str, Value, bool)>,
    pub settled: bool,
    pub checkpoint: bool,
    pub phz_update: bool,
}
impl Changes {
    fn send(&mut self, uid: i64, cmd: i32, data: Value) {
        if uid > 0 {
            self.messages.push((uid, cmd, data));
        }
    }
    fn all(&mut self, cmd: i32, data: Value) {
        self.messages.push((0, cmd, data));
    }
    fn record(&mut self, name: &'static str, data: Value, auto: bool) {
        self.events.push((name, data, auto));
    }
}

fn play_view(p: &Play) -> Value {
    let mut v = json!({"seat":p.seat,"cardIds":p.card_ids,"kind":p.kind,"kindLabel":(["跟牌","毙","垫牌","垫牌"][p.kind])});
    if p.baofu {
        v["baofu"] = json!(true);
    }
    if let Some(pat) = &p.pattern {
        let mut summary = json!(pat);
        summary.as_object_mut().unwrap().remove("levelsDesc");
        summary["typeLabel"] = json!(pat.label());
        summary["groupLabel"] = json!(["主牌", "黑桃", "红桃", "梅花", "方片"][pat.group as usize]);
        v["pattern"] = summary;
    }
    v
}
pub fn int(data: &Value, key: &str, default: i32) -> i32 {
    data[key]
        .as_i64()
        .and_then(|n| n.try_into().ok())
        .or_else(|| data[key].as_str()?.parse().ok())
        .unwrap_or(default)
}
// WebSocket 只在入口解析参数，托管直接提交同一类型的操作。
enum Action<'a> {
    Bid(i32),
    Declare(&'a str),
    Bury(Cards),
    Play(Cards),
    Surrender,
    Trustee(bool),
    CallBig,
    Paohuzi { step: i32, choice: usize },
}

impl<'a> Action<'a> {
    fn parse(cmd: i32, d: &'a Value, g: &Game) -> Rule<Self> {
        let cards = || Cards::deserialize(&d["cardIds"]).map_err(|_| (30006, "请选择有效手牌"));
        Ok(match cmd {
            1101 => Self::Bid(int(d, "score", 0)),
            1102 => Self::Declare(d["trump"].as_str().unwrap_or("")),
            1103 => Self::Bury(cards()?),
            1104 => Self::Play(cards()?),
            1105 => Self::Surrender,
            1106 => Self::Trustee(d["auto"].as_bool().unwrap_or(true)),
            1107 => {
                if d["gameId"] != g.game_id || int(d, "trickNo", -1) != g.trick_no {
                    return Err((20005, "本轮已结束"));
                }
                Self::CallBig
            }
            1110 => {
                if d["gameId"] != g.game_id {
                    return Err((20005, "当前不是这局跑胡子"));
                }
                if g.paohuzi.as_ref().is_some_and(|p| p.automatic().is_some()) {
                    return Err((30009, "正在自动处理"));
                }
                Self::Paohuzi {
                    step: int(d, "step", -1),
                    choice: int(d, "choice", -1) as usize,
                }
            }
            _ => return Err((10003, "未知命令")),
        })
    }
}
impl Room {
    pub fn new(data: &Value) -> Rule<Self> {
        let game_type = data["gameType"].as_str().unwrap_or("sandaha");
        let red_black = data["redBlack"].as_bool().unwrap_or(true);
        let rule_profile_id = match game_type {
            "sandaha" => "hunan_standard",
            "paohuzi" if red_black => "paohuzi_red_black",
            "paohuzi" => "paohuzi_plain",
            _ => return Err((20005, "玩法暂未开放")),
        };
        let base_stake = int(data, "baseStake", 10);
        let total_rounds = int(data, "totalRounds", 8);
        if !matches!(base_stake, 1 | 5 | 10) {
            return Err((20005, "底注可选 1、5、10"));
        }
        if !matches!(total_rounds, 8 | 16 | 32) {
            return Err((20005, "局数可选 8、16、32"));
        }
        Ok(Self {
            room_id: format!("R{:032x}", rand::random::<u128>()),
            game_type: game_type.into(),
            rule_profile_id: rule_profile_id.into(),
            red_black,
            base_stake,
            total_rounds,
            created_at: now(),
            active_at: now(),
            ..Self::default()
        })
    }
    pub fn join(&mut self, uid: i64, nick: &str) -> Rule<usize> {
        if uid != 0
            && let Some(s) = self.seat(uid)
        {
            return Ok(s);
        }
        if self.status != Waiting {
            return Err((20005, "对局进行中或已结束，无法加入"));
        }
        let seat = (0..4)
            .find(|&i| self.seats.iter().all(|s| s.seat != i))
            .ok_or((20002, "房间已满"))?;
        let robot = uid == 0;
        if self.seats.is_empty() {
            self.owner_user_id = uid;
            self.owner_seat = seat;
        }
        self.seats.push(Seat {
            seat,
            user_id: uid,
            nickname: nick.into(),
            robot,
            ai_level: Some("L1".into()),
            score: 0,
            ready: robot || self.owner_seat == seat,
            online: !robot,
            offline_at: 0,
        });
        self.seats.sort_by_key(|s| s.seat);
        Ok(seat)
    }
    pub fn seat(&self, uid: i64) -> Option<usize> {
        self.seats
            .iter()
            .find(|s| s.user_id == uid && !s.robot)
            .map(|s| s.seat)
    }
    pub fn active(&self) -> bool {
        matches!(self.status, Playing | Settling)
    }
    pub fn online(&self) -> bool {
        self.seats.iter().any(|s| s.online)
    }
    pub fn summary(&self) -> Value {
        let seats:Vec<_>=self.seats.iter().map(|s|json!({"seat":s.seat,"nickname":s.nickname,"robot":s.robot,"online":s.online,"ready":s.ready,"score":s.score})).collect();
        let owner = self
            .seats
            .iter()
            .find(|s| s.seat == self.owner_seat)
            .map(|s| &s.nickname);
        json!({"roomId":self.room_id,"roomCode":self.room_code,"baseStake":self.base_stake,"gameType":self.game_type,"redBlack":self.red_black,
            "status":self.status,"roundNo":self.round_no,"ownerSeat":self.owner_seat,"ownerUserId":self.owner_user_id,"owner":owner,
            "totalRounds":self.total_rounds,"humans":self.seats.iter().filter(|s|!s.robot).count(),"total":seats.len(),"seats":seats,"createdAt":self.created_at})
    }
    fn players(&self, over: bool) -> Vec<Value> {
        self.seats
            .iter()
            .map(|s| {
                let mut v = json!(s);
                v["online"] = json!(s.online);
                v["isOwner"] = json!(s.seat == self.owner_seat);
                if over {
                    v["coinDelta"] =
                        json!(self.game.settlement.as_ref().unwrap().per_seat_delta[s.seat]);
                }
                v
            })
            .collect()
    }
    fn state(&self, s: usize) -> Value {
        json!({"roomId":self.room_id,"roomCode":self.room_code,"baseStake":self.base_stake,"ruleProfileId":self.rule_profile_id,
            "gameType":self.game_type,"redBlack":self.red_black,"timers":{"bidSec":60,"declareSec":60,"burySec":90,"playSec":60},
            "ownerSeat":self.owner_seat,"ownerUserId":self.owner_user_id,"totalRounds":self.total_rounds,"roundNo":self.round_no,
            "status":self.status,"yourSeat":s,"seats":self.players(false)})
    }
    pub fn snapshot(&self, s: usize) -> Value {
        let mut v = self.state(s);
        if self.round_no == 0 {
            return v;
        }
        let g = &self.game;
        let mut add = |data: Value| {
            if let Value::Object(fields) = data {
                v.as_object_mut().unwrap().extend(fields);
            }
        };
        add(
            json!({"phase":g.phase,"gameId":g.game_id,"dealerSeat":g.dealer_seat,"hand":g.hands[s],"handCounts":g.counts(),
            "turnSeat":g.turn_seat,"deadline":self.deadline,"trustee":g.trustee,"online":self.seats.iter().map(|x|i32::from(x.online)).collect::<Vec<_>>()}),
        );
        if let Some(r) = &g.settlement {
            add(json!({"settlement":r,"nextFirstBidSeat":r.next_first_bid_seat}));
        }
        if let Some(p) = &g.paohuzi {
            v["paohuzi"] = p.view(s);
            return v;
        }
        add(
            json!({"bidScore":g.bid_score,"firstBidSeat":g.first_bid_seat,"currentLowest":g.current_lowest,"currentBidder":g.current_bidder,
            "baofuSeats":g.baofu_seats().collect::<Vec<_>>(),
            "bidActions":g.bid_actions,"currentTrick":g.current_trick.iter().map(play_view).collect::<Vec<_>>(),"trickNo":g.trick_no,
            "xianTrickPoints":g.xian_trick_points,"zhuangTrickPoints":g.zhuang_trick_points,"firstPlayDone":g.first_play_done,"surrender":g.surrender,
            "history":g.history.iter().map(|h|json!({"trickNo":h.trick_no,"winnerSeat":h.winner_seat,"points":h.points,"plays":h.plays.iter().map(play_view).collect::<Vec<_>>()})).collect::<Vec<_>>()}),
        );
        if g.phase == Phase::Playing && g.turn_seat == s as i32 {
            add(g.hint(s));
        }
        if g.current_bidder == s as i32 {
            v["forced"] = json!(g.forced(s));
        }
        if let Some(t) = &g.trump {
            v["trump"] = json!(t);
        }
        if g.dealer_seat == s as i32 {
            v["bottom"] = json!(g.bottom);
        } else {
            v["bigCalls"] = json!(g.big_calls);
        }
        v
    }
    // 仅在同一局的两个进行中状态之间调用。新局、重连和结算始终使用完整快照。
    pub fn phz_delta(&self, previous: &Self, seat: usize) -> Value {
        let g = &self.game;
        let mut data = json!({"gameId":g.game_id,"turnSeat":g.turn_seat,"deadline":self.deadline});
        data["paohuzi"] = g
            .paohuzi
            .as_ref()
            .unwrap()
            .update(seat, previous.game.paohuzi.as_ref());
        if g.hands[seat] != previous.game.hands[seat] {
            data["hand"] = json!(g.hands[seat]);
        }
        if g.counts() != previous.game.counts() {
            data["handCounts"] = json!(g.counts());
        }
        data
    }
    pub fn states(&self, out: &mut Changes) {
        for st in self.seats.iter().filter(|s| s.online) {
            out.send(st.user_id, 2001, self.state(st.seat));
        }
    }
    fn snapshots(&self, out: &mut Changes) {
        for st in self.seats.iter().filter(|s| s.online) {
            out.send(st.user_id, 2040, self.snapshot(st.seat));
        }
    }
    pub fn refresh(&mut self) {
        self.deadline = now()
            + if self.game.phase == Phase::BuryBottom {
                90000
            } else {
                60000
            };
    }
    pub fn schedule(&mut self) {
        self.auto_at = 0;
        if self.status != Playing || self.cleanup_at != 0 {
            return;
        }
        let g = &self.game;
        let s = g.actor() as usize;
        let delay = if let Some(ms) = g.paohuzi.as_ref().and_then(|p| p.automatic()) {
            ms
        } else if self.seats[s].robot {
            900
        } else if g.trustee[s] == 1 {
            400
        } else {
            return;
        };
        self.auto_at = now() + delay;
    }
    pub fn connect(&mut self, uid: i64, out: &mut Changes) -> Rule {
        let st = self
            .seats
            .iter_mut()
            .find(|s| s.user_id == uid)
            .ok_or((20004, "你不在该房间中"))?;
        let s = st.seat;
        st.online = true;
        st.offline_at = 0;
        self.active_at = now();
        if self.cleanup_at != 0 {
            self.cleanup_at = 0;
            for seat in &mut self.seats {
                if !seat.online && !seat.robot {
                    seat.offline_at = now();
                }
            }
            if self.status == Settling && self.deadline <= now() {
                self.deadline = now() + 8000;
            }
        }
        if self.status == Playing {
            if self.game.trustee[s] == 1 {
                self.trustee(s, false, out);
            } else if self.game.actor() == s as i32 {
                self.refresh();
                out.all(2026, json!({"seat":s,"deadline":self.deadline}));
            }
            self.schedule();
        }
        self.states(out);
        out.send(uid, 2040, self.snapshot(s));
        Ok(())
    }
    pub fn leave(&mut self, uid: i64, detach: bool, out: &mut Changes) {
        let Some(pos) = self.seats.iter().position(|s| s.user_id == uid) else {
            return;
        };
        self.active_at = now();
        self.seats[pos].online = false;
        self.seats[pos].offline_at = now();
        if !detach && self.status != Finished {
            if self.status == Waiting {
                self.seats.remove(pos);
            }
            let Some(next) = self.seats.iter_mut().find(|s| s.user_id != uid && !s.robot) else {
                self.status = Aborted;
                return;
            };
            if uid == self.owner_user_id {
                out.checkpoint = matches!(self.status, Playing | Settling);
                self.owner_user_id = next.user_id;
                self.owner_seat = next.seat;
                if self.status == Waiting {
                    next.ready = true;
                }
            }
        }
        if self.status == Settling {
            self.check_ready(out);
        } else {
            self.states(out);
        }
    }
    fn check_ready(&mut self, out: &mut Changes) {
        if self.online() && self.seats.iter().all(|s| !s.online || s.ready) {
            self.start(out);
        } else {
            self.states(out);
        }
    }
    pub fn start(&mut self, out: &mut Changes) {
        let first = self
            .game
            .settlement
            .as_ref()
            .map_or_else(|| rand::random_range(0..4), |r| r.next_first_bid_seat);
        self.first_bid_seat = first;
        self.round_no += 1;
        self.event_seq = 0;
        self.status = Playing;
        let mut g = Game::deal(
            first,
            self.round_no,
            self.base_stake,
            rand::random(),
            (self.game_type == "paohuzi").then_some(self.red_black),
        );
        for st in &mut self.seats {
            if !st.online && !st.robot {
                g.trustee[st.seat] = self.game.trustee[st.seat];
                st.offline_at = now();
            }
        }
        self.game = g;
        self.round_started_at = now();
        self.refresh();
        self.schedule();
        let g = &self.game;
        out.record("DEAL",json!({"seed":g.seed,"firstBidSeat":first,"roundNo":self.round_no,"totalRounds":self.total_rounds,"gameType":self.game_type,"redBlack":self.red_black}),false);
        self.states(out);
        if g.paohuzi.is_some() {
            self.snapshots(out);
            return;
        }
        out.all(2010,json!({"roundNo":self.round_no,"totalRounds":self.total_rounds,"firstBidSeat":first,"trustee":g.trustee,
            "baseStake":self.base_stake,"roomCode":self.room_code,"gameId":g.game_id,"seats":self.players(false)}));
        for st in &self.seats {
            out.send(st.user_id,2011,json!({"seat":st.seat,"hand":g.hands[st.seat],"handCounts":g.counts(),"firstBidSeat":first,"deadline":self.deadline,"roundNo":self.round_no}));
        }
        self.bid_turn(out);
    }
    fn bid_turn(&self, out: &mut Changes) {
        let g = &self.game;
        out.all(2012,json!({"seat":g.current_bidder,"currentLowest":g.current_lowest,"minNext":if g.current_lowest==0{80}else{g.current_lowest-5},
            "deadline":self.deadline,"forced":g.forced(g.current_bidder as usize)}));
    }
    fn hint(&self, out: &mut Changes) {
        let g = &self.game;
        let s = g.turn_seat as usize;
        if self.seats[s].robot {
            return;
        }
        let mut hint = g.hint(s);
        hint["seat"] = json!(s);
        hint["trickNo"] = json!(g.trick_no);
        out.send(self.seats[s].user_id, 2025, hint);
    }
    fn play_turn(&self, out: &mut Changes) {
        let g = &self.game;
        let new = g.current_trick.is_empty();
        out.all(2020,json!({"seat":g.turn_seat,"trickNo":g.trick_no,"leadSeat":g.leader_seat,"leadGroup":g.lead().map_or(-1,|p|p.group),
            "mustPlayCount":g.current_trick.first().map_or(0,|p|p.card_ids.len()),"deadline":self.deadline,"isFirstPlay":new,"newTrick":new}));
        self.hint(out);
    }
    fn trustee(&mut self, s: usize, auto: bool, out: &mut Changes) {
        self.game.trustee[s] = i32::from(auto);
        let data = json!({"seat":s,"auto":auto});
        out.all(2023, data.clone());
        out.record("TRUSTEE", data, auto);
        if self.game.actor() == s as i32 {
            if !auto {
                self.refresh();
                out.all(2026, json!({"seat":s,"deadline":self.deadline}));
            }
            self.schedule();
            if self.game.phase == Phase::Playing && self.game.paohuzi.is_none() {
                self.hint(out);
            }
        }
    }
    pub fn settle(&mut self, out: &mut Changes) {
        self.auto_at = 0;
        let more = self.round_no < self.total_rounds;
        self.status = if more { Settling } else { Finished };
        self.deadline = if more { now() + 8000 } else { 0 };
        let g = &self.game;
        let r = g.settlement.as_ref().unwrap();
        for st in &mut self.seats {
            st.ready = st.robot;
            st.score += r.per_seat_delta[st.seat];
        }
        if let Some(cards) = &r.bottom_cards {
            out.all(2024,json!({"bottom":cards,"multiplier":r.undercut_mult,"bottomPoints":r.bottom_points,"xianScore":r.xian_score}));
        }
        out.record("SETTLE", json!({"settlement":r}), false);
        out.settled = true;
        out.all(2030,json!({"gameId":g.game_id,"roundNo":self.round_no,"totalRounds":self.total_rounds,"status":self.status,"deadline":self.deadline,
            "settlement":r,"nextFirstBidSeat":r.next_first_bid_seat,"baseStake":self.base_stake,"roomCode":self.room_code,"seats":self.players(true)}));
        self.states(out);
    }
}

impl Room {
    pub fn command(&mut self, uid: i64, cmd: i32, d: &Value, out: &mut Changes) -> Rule {
        let s = self.seat(uid).ok_or((20004, "你不在该房间中"))?;
        let owner = uid == self.owner_user_id;
        self.active_at = now();
        match cmd {
            1004 => {
                if self.status != Waiting || owner {
                    return Err((20005, "当前无需准备"));
                }
                let ready = d["ready"].as_bool().unwrap_or(true);
                self.seats.iter_mut().find(|st| st.seat == s).unwrap().ready = ready;
                out.all(2004, json!({"seat":s,"ready":ready}));
                self.states(out);
            }
            1006 => {
                if !owner {
                    return Err((20004, "只有房主可以移出玩家"));
                }
                if self.status != Waiting {
                    return Err((20005, "对局进行中不能移出玩家"));
                }
                let target = int(d, "seat", -1) as usize;
                if target == s {
                    return Err((20002, "不能移出自己"));
                }
                let pos = self
                    .seats
                    .iter()
                    .position(|st| st.seat == target && !st.robot)
                    .ok_or((20002, "座位不存在"))?;
                let st = self.seats.remove(pos);
                out.send(st.user_id,2006,json!({"roomId":self.room_id,"roomCode":self.room_code,"reason":"你已被房主移出房间"}));
                out.all(
                    2003,
                    json!({"seat":target,"nickname":st.nickname,"reason":"kick"}),
                );
                self.states(out);
            }
            1007 | 1013 => {
                if !owner {
                    return Err((20004, "只有房主可以解散房间"));
                }
                if self.active() {
                    return Err((20005, "对局进行中，不能删除房间"));
                }
                self.status = Aborted;
                out.all(2005,json!({"roomId":self.room_id,"roomCode":self.room_code,"reason":"房主已删除房间"}));
            }
            1008 => {
                if !owner {
                    return Err((20004, "只有房主可以开始游戏"));
                }
                if self.status != Waiting {
                    return Err((20005, "当前不能开局"));
                }
                if self.seats.len() != 4 {
                    return Err((20005, "等待其他玩家入座"));
                }
                if self
                    .seats
                    .iter()
                    .any(|st| !st.robot && (!st.online || !st.ready))
                {
                    return Err((20005, "等待玩家上线并准备"));
                }
                self.start(out);
            }
            1009 => {
                out.send(uid, 2001, self.state(s));
                out.send(uid, 2040, self.snapshot(s));
            }
            1015 => {
                if self.status == Settling
                    && d["gameId"] == self.game.game_id
                    && self.seats[s].online
                {
                    self.seats[s].ready = true;
                    self.check_ready(out);
                }
            }
            1101..=1107 | 1110 => {
                if self.status != Playing {
                    return Err((20005, "当前没有进行中的对局"));
                }
                self.action(s, Action::parse(cmd, d, &self.game)?, false, out)?;
            }
            _ => return Err((10003, "未知命令")),
        }
        Ok(())
    }
    fn action(&mut self, s: usize, action: Action<'_>, auto: bool, out: &mut Changes) -> Rule {
        match action {
            Action::Bid(score) => {
                self.game.bid(s, score)?;
                self.refresh();
                let g = &self.game;
                let result =
                    json!({"seat":s,"score":score,"auto":auto,"currentLowest":g.current_lowest});
                out.all(2013, result.clone());
                if g.phase == Phase::DeclareTrump {
                    let dealer = json!({"seat":s,"score":score,"auto":auto,"dealerSeat":g.dealer_seat,"bidScore":g.bid_score,
                        "allPass":g.passed.iter().all(|&b|b),"deadline":self.deadline});
                    out.record("DEALER_DECIDED", dealer.clone(), auto);
                    out.all(2014, dealer);
                    for st in &self.seats {
                        let mut data = json!({"seat":s,"dealerSeat":g.dealer_seat,"handCounts":g.counts(),"count":8,"deadline":self.deadline});
                        if st.seat as i32 == g.dealer_seat {
                            data["hand"] = json!(g.hands[st.seat]);
                            data["bottom"] = json!(g.bottom);
                        }
                        out.send(st.user_id, 2015, data);
                    }
                } else {
                    out.record("BID", result, auto);
                    self.bid_turn(out);
                }
            }
            Action::Declare(trump) => {
                self.game.declare(s, trump)?;
                self.refresh();
                let data =
                    json!({"seat":s,"trump":self.game.trump,"auto":auto,"deadline":self.deadline});
                out.record("TRUMP_DECLARED", data.clone(), auto);
                out.all(2016, data);
            }
            Action::Bury(cards) => {
                self.game.bury(s, cards)?;
                self.refresh();
                let g = &self.game;
                out.record(
                    "BURY",
                    json!({"seat":s,"cardIds":g.buried,"auto":auto,"handCounts":g.counts()}),
                    auto,
                );
                for st in &self.seats {
                    let mut data = json!({"seat":s,"handCounts":g.counts(),"auto":auto,"deadline":self.deadline});
                    if st.seat == s {
                        data["hand"] = json!(g.hands[s]);
                    }
                    out.send(st.user_id, 2017, data);
                }
                self.play_turn(out);
            }
            Action::Play(cards) => {
                let no = self.game.trick_no;
                self.game.play(s, cards)?;
                self.refresh();
                let g = &self.game;
                let completed = g.current_trick.is_empty();
                let plays = if completed {
                    &g.history.last().unwrap().plays
                } else {
                    &g.current_trick
                };
                let mut data = play_view(plays.last().unwrap());
                data["auto"] = json!(auto);
                data["handCounts"] = json!(g.counts());
                data["trickNo"] = json!(no);
                out.record("PLAY", data.clone(), auto);
                out.all(2021, data);
                let finished = g.phase == Phase::Finished;
                if completed {
                    let h = g.history.last().unwrap();
                    let tr = json!({"trickNo":no,"winnerSeat":h.winner_seat,"plays":h.plays.iter().map(play_view).collect::<Vec<_>>(),"trickPoints":h.points,
                        "xianTrickPoints":g.xian_trick_points,"zhuangTrickPoints":g.zhuang_trick_points,"handCounts":g.counts(),
                        "nextLeaderSeat":g.leader_seat,"nextDeadline":if finished{0}else{self.deadline},"gameFinished":finished});
                    out.record("TRICK_RESULT", tr.clone(), auto);
                    out.all(2022, tr);
                }
                if !finished {
                    self.play_turn(out);
                }
            }
            Action::Surrender => {
                self.game.surrender(s)?;
                out.all(2018, json!({"seat":s}));
            }
            Action::Trustee(enabled) => {
                self.trustee(s, enabled, out);
                return Ok(());
            }
            Action::CallBig => {
                let g = &mut self.game;
                if g.paohuzi.is_some()
                    || g.dealer_seat == s as i32
                    || !g
                        .current_trick
                        .iter()
                        .any(|p| p.seat as i32 == g.dealer_seat)
                {
                    return Err((20005, "本轮庄家出牌后，闲家才能喊大"));
                }
                if !g.big_calls.contains(&s) {
                    g.big_calls.push(s);
                    let data = json!({"seat":s,"gameId":g.game_id,"trickNo":g.trick_no});
                    out.record("CALL_BIG", data.clone(), false);
                    for st in &self.seats {
                        if st.seat as i32 != g.dealer_seat {
                            out.send(st.user_id, 2027, data.clone());
                        }
                    }
                }
                return Ok(());
            }
            Action::Paohuzi { step, choice } => {
                self.game.phz_action(s, step, choice)?;
                self.refresh();
                out.record(
                    "PAOHUZI_ACTION",
                    json!({"seat":s,"step":step,"choice":choice}),
                    auto,
                );
            }
        }
        if self.game.phase == Phase::Finished {
            self.settle(out);
        } else {
            self.schedule();
        }
        if self.game.paohuzi.is_some() {
            if self.status == Playing {
                out.phz_update = true;
            } else {
                self.snapshots(out);
            }
        }
        Ok(())
    }
    pub fn next_wake(&self) -> i64 {
        if self.cleanup_at > 0 {
            return self.cleanup_at;
        }
        match self.status {
            Playing => {
                let mut next = if self.auto_at > 0 {
                    self.auto_at
                } else {
                    i64::MAX
                };
                for st in &self.seats {
                    if !st.online && !st.robot && self.game.trustee[st.seat] == 0 {
                        next = next.min(st.offline_at + 120000);
                    }
                }
                next
            }
            Settling => self.deadline,
            _ => {
                self.active_at
                    + if !self.online() {
                        OFFLINE_RETENTION_MS
                    } else if self.status == Waiting {
                        1800000
                    } else {
                        600000
                    }
            }
        }
    }
    pub fn tick(&mut self, out: &mut Changes) -> Rule {
        let time = now();
        if self.next_wake() > time {
            return Ok(());
        }
        if self.cleanup_at != 0 || !self.active() {
            self.status = Aborted;
            return Ok(());
        }
        self.active_at = time;
        if self.status == Settling {
            if self.online() {
                self.start(out);
            } else {
                self.cleanup_at = time + 300000;
            }
            return Ok(());
        }
        for s in 0..4 {
            let st = &self.seats[s];
            if !st.online
                && !st.robot
                && self.game.trustee[s] == 0
                && st.offline_at + 120000 <= time
            {
                self.trustee(s, true, out);
            }
        }
        if self.auto_at == 0 || self.auto_at > time {
            return Ok(());
        }
        let g = &self.game;
        let s = g.actor() as usize;
        let action = match g.phase {
            Phase::Bidding => Action::Bid(g.choose_bid(s)),
            Phase::DeclareTrump => Action::Declare(g.choose_trump(s)),
            Phase::BuryBottom => Action::Bury(g.choose_bury(s)),
            Phase::Playing => {
                if let Some(p) = &g.paohuzi {
                    Action::Paohuzi {
                        step: p.step,
                        choice: p.auto_choice(g),
                    }
                } else {
                    Action::Play(g.choose_play(s))
                }
            }
            Phase::Finished => return Ok(()),
        };
        self.action(s, action, true, out)
    }
}
