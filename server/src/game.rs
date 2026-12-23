use crate::{
    cards::{self, Play, SUITS},
    paohuzi::Paohuzi,
};
use serde::{Deserialize, Serialize};

pub type Cards = Vec<i32>;
pub type Rule<T = ()> = Result<T, (i32, &'static str)>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Phase {
    #[default]
    Bidding,
    DeclareTrump,
    BuryBottom,
    Playing,
    Finished,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settlement {
    pub grade: String,
    pub grade_label: String,
    pub xian_win: bool,
    pub xian_score: i32,
    pub bid_score: i32,
    pub delta: i32,
    pub undercut_mult: i32,
    pub bottom_points: i32,
    pub trick_points: i32,
    pub base_stake: i32,
    pub bottom_cards: Option<Cards>,
    pub surrender: bool,
    pub early_finish: bool,
    pub dealer_stayed: bool,
    pub dealer_seat: i32,
    pub next_first_bid_seat: usize,
    pub per_seat_delta: [i32; 4],
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trick {
    pub trick_no: i32,
    pub winner_seat: usize,
    pub plays: Vec<Play>,
    pub points: i32,
    pub trump_win: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastTrick {
    winner_seat: usize,
    winner_is_xian: bool,
    trump_win: bool,
    is_throw: bool,
    tractor_pairs: usize,
    pairs: usize,
    points: i32,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Game {
    pub game_id: String,
    pub round_no: i32,
    pub phase: Phase,
    pub dealer_seat: i32,
    pub bid_score: i32,
    pub first_bid_seat: usize,
    pub current_bidder: i32,
    pub current_lowest: i32,
    pub last_bidder_seat: i32,
    pub bid_actions: [i32; 4],
    pub passed: [bool; 4],
    pub bid_acted_count: i32,
    pub seed: i64,
    pub base_stake: i32,
    pub hands: [Cards; 4],
    pub bottom: Cards,
    pub buried: Cards,
    pub trump: Option<String>,
    pub leader_seat: i32,
    pub turn_seat: i32,
    pub trick_no: i32,
    pub current_trick: Vec<Play>,
    // 已完成的轮次不可变。提交下一步时仅复制引用，保留事务失败时的原牌局。
    pub history: Vec<std::sync::Arc<Trick>>,
    pub xian_trick_points: i32,
    pub zhuang_trick_points: i32,
    pub first_play_done: bool,
    pub surrender: bool,
    pub trustee: [i32; 4],
    pub big_calls: Vec<usize>,
    pub settlement: Option<Settlement>,
    pub last_trick: Option<LastTrick>,
    pub paohuzi: Option<Paohuzi>,
}

// 沿用旧服务的 48 位线性同余生成器和洗牌顺序，旧事件的 seed 可重现牌局。
fn shuffle(deck: &mut [i32], seed: i64) {
    const MASK: u64 = (1 << 48) - 1;
    const A: u64 = 0x5deece66d;
    let mut state = (seed as u64 ^ A) & MASK;
    for n in (2..=deck.len()).rev() {
        let j = loop {
            state = state.wrapping_mul(A).wrapping_add(11) & MASK;
            let bits = (state >> 17) as usize;
            if n.is_power_of_two() {
                break (bits * n) >> 31;
            }
            if bits - bits % n + n - 1 <= i32::MAX as usize {
                break bits % n;
            }
        };
        deck.swap(n - 1, j);
    }
}
impl Game {
    pub fn deal(
        first: usize,
        round_no: i32,
        base_stake: i32,
        seed: i64,
        phz: Option<bool>,
    ) -> Self {
        let mut g = Self {
            game_id: format!("G{:032x}", rand::random::<u128>()),
            round_no,
            base_stake,
            seed,
            first_bid_seat: first,
            dealer_seat: -1,
            current_bidder: first as i32,
            last_bidder_seat: -1,
            bid_actions: [-1; 4],
            leader_seat: -1,
            turn_seat: -1,
            ..Self::default()
        };
        if let Some(red_black) = phz {
            let mut deck: Cards = (0..80).map(|c| c / 4).collect();
            shuffle(&mut deck, seed);
            g.phase = Phase::Playing;
            g.dealer_seat = first as i32;
            g.current_bidder = -1;
            for (i, c) in deck.drain(..57).enumerate() {
                g.hands[(first + i) % 4].push(c);
            }
            for h in &mut g.hands {
                h.sort_unstable();
            }
            g.paohuzi = Some(Paohuzi::start(&mut g, red_black, deck));
        } else {
            let mut deck: Cards = (0..92).collect();
            shuffle(&mut deck, seed);
            for (i, c) in deck.drain(..84).enumerate() {
                g.hands[i % 4].push(c);
            }
            g.bottom = deck;
        }
        g
    }
    pub fn actor(&self) -> i32 {
        if self.phase == Phase::Bidding {
            self.current_bidder
        } else {
            self.turn_seat
        }
    }
    pub fn counts(&self) -> [usize; 4] {
        self.hands.each_ref().map(Vec::len)
    }
    pub fn forced(&self, s: usize) -> bool {
        (self.current_lowest == 0 || self.current_lowest > 70)
            && self.hands[s]
                .iter()
                .filter(|&&c| cards::constant(c))
                .count()
                >= 7
    }
    pub fn bid(&mut self, s: usize, score: i32) -> Rule {
        if self.phase != Phase::Bidding {
            return Err((20005, "当前阶段不能叫分"));
        }
        if self.current_bidder != s as i32 {
            return Err((30001, "不在你的回合"));
        }
        if !(0..=80).contains(&score) || score % 5 != 0 {
            return Err((30002, "叫分必须为 5 的倍数且在 5~80 之间"));
        }
        if self.forced(s) && (score == 0 || score > 70) {
            return Err((30002, "持有 7 张及以上常主，必须叫到 70 分或以下"));
        }
        if score == 0 {
            self.passed[s] = true;
        } else {
            if self.current_lowest > 0 && score >= self.current_lowest {
                return Err((30002, "叫分必须比当前最低分低至少 5 分"));
            }
            self.current_lowest = score;
            self.last_bidder_seat = s as i32;
        }
        self.bid_actions[s] = score;
        let mut active = (1..=4).map(|i| (s + i) % 4).filter(|&i| !self.passed[i]);
        let next = active.next().unwrap_or(self.first_bid_seat);
        if score != 5 && active.next().is_some() {
            self.current_bidder = next as i32;
            return Ok(());
        }
        let dealer = if score == 5 { s } else { next };
        self.dealer_seat = dealer as i32;
        self.bid_score = if self.current_lowest > 0 {
            self.current_lowest
        } else {
            80
        };
        self.hands[dealer].extend(&self.bottom);
        self.phase = Phase::DeclareTrump;
        self.current_bidder = -1;
        self.turn_seat = self.dealer_seat;
        Ok(())
    }
    pub fn declare(&mut self, s: usize, trump: &str) -> Rule {
        if self.phase != Phase::DeclareTrump {
            return Err((20005, "当前阶段不能定主"));
        }
        if s as i32 != self.dealer_seat {
            return Err((30004, "只有庄家可以定主"));
        }
        if !SUITS.contains(&trump) {
            return Err((30004, "非法主牌"));
        }
        self.trump = Some(trump.into());
        self.phase = Phase::BuryBottom;
        Ok(())
    }
    pub fn bury(&mut self, s: usize, cards: Cards) -> Rule {
        if self.phase != Phase::BuryBottom {
            return Err((20005, "当前阶段不能扣底"));
        }
        if s as i32 != self.dealer_seat {
            return Err((30005, "只有庄家可以扣底"));
        }
        if cards.len() != 8 {
            return Err((30005, "必须扣 8 张底牌"));
        }
        for (i, c) in cards.iter().enumerate() {
            if cards[..i].contains(c) {
                return Err((30005, "扣底牌重复"));
            }
            if !self.hands[s].contains(c) {
                return Err((30005, "扣底牌不在手牌中"));
            }
        }
        self.hands[s].retain(|c| !cards.contains(c));
        self.bottom = cards.clone();
        self.buried = cards;
        self.phase = Phase::Playing;
        self.trick_no = 1;
        self.leader_seat = self.dealer_seat;
        Ok(())
    }
    pub fn surrender(&mut self, s: usize) -> Rule {
        if self.paohuzi.is_some() {
            return Err((30011, "跑胡子不能投降"));
        }
        if self.dealer_seat != s as i32 {
            return Err((30011, "只有庄家可以投降"));
        }
        if self.first_play_done
            || !matches!(
                self.phase,
                Phase::DeclareTrump | Phase::BuryBottom | Phase::Playing
            )
        {
            return Err((30011, "当前时机不能投降（仅收底后、首次出牌前）"));
        }
        self.surrender = true;
        self.finish(false);
        Ok(())
    }
    pub fn play(&mut self, s: usize, cards: Cards) -> Rule {
        if self.paohuzi.is_some() {
            return Err((30009, "请使用跑胡子操作"));
        }
        if self.phase != Phase::Playing {
            return Err((20005, "当前阶段不能出牌"));
        }
        if self.turn_seat != s as i32 {
            return Err((30001, "不在你的回合"));
        }
        let play = self.validate(s, cards)?;
        self.hands[s].retain(|c| !play.card_ids.contains(c));
        self.current_trick.push(play);
        self.first_play_done = true;
        if self.current_trick.len() < 4 {
            self.turn_seat = (s as i32 + 1) % 4;
            return Ok(());
        }
        let plays = std::mem::take(&mut self.current_trick);
        let win = cards::winner(&plays);
        let winner_seat = win.seat;
        let p = win.pattern.as_ref().unwrap();
        let points = plays.iter().map(|x| cards::total(&x.card_ids)).sum::<i32>();
        let winner_is_xian = winner_seat as i32 != self.dealer_seat;
        if winner_is_xian {
            self.xian_trick_points += points
        } else {
            self.zhuang_trick_points += points
        }
        let trump_win = p.group == 0;
        self.last_trick = Some(LastTrick {
            winner_seat,
            winner_is_xian,
            trump_win,
            is_throw: p.is_throw,
            tractor_pairs: p.tractor_pairs,
            pairs: p.pairs,
            points,
        });
        self.history.push(std::sync::Arc::new(Trick {
            trick_no: self.trick_no,
            winner_seat,
            plays,
            points,
            trump_win,
        }));
        self.big_calls.clear();
        if self.hands[0].is_empty() {
            self.finish(false)
        } else if self.xian_trick_points - self.bid_score >= 70
            || (self.xian_trick_points < 5
                && self
                    .hands
                    .iter()
                    .flatten()
                    .chain(&self.bottom)
                    .all(|&c| cards::points(c) == 0))
        {
            self.finish(true)
        } else {
            self.leader_seat = winner_seat as i32;
            self.turn_seat = self.leader_seat;
            self.trick_no += 1;
        }
        Ok(())
    }
    fn finish(&mut self, early_finish: bool) {
        self.phase = Phase::Finished;
        self.turn_seat = -1;
        self.leader_seat = -1;
        let normal = !self.surrender && !early_finish;
        let bottom_points = if normal {
            cards::total(&self.bottom)
        } else {
            0
        };
        let undercut_mult = match &self.last_trick {
            Some(t) if normal && t.trump_win && t.winner_is_xian => if t.is_throw {
                1
            } else {
                2 * (t.tractor_pairs.max(t.pairs)) as i32
            }
            .max(1),
            _ => 0,
        };
        let xian_score = self.xian_trick_points + bottom_points * undercut_mult;
        let delta = xian_score - self.bid_score;
        let (grade, label, factor) = if self.surrender && self.bid_score < 55 {
            ("XIAN_XIAO_GUANG", "闲家小光", 2)
        } else if self.surrender {
            ("XIAN_DOWN_ZHUANG", "闲家垮庄", 1)
        } else if delta >= 70 {
            ("XIAN_DA_GUANG", "闲家大光", 3)
        } else if delta >= 40 {
            ("XIAN_XIAO_GUANG", "闲家小光", 2)
        } else if delta >= 0 {
            ("XIAN_DOWN_ZHUANG", "闲家垮庄", 1)
        } else if xian_score < 5 {
            ("ZHUANG_DA_GUANG", "庄家大光", -3)
        } else if xian_score <= 30 {
            ("ZHUANG_XIAO_GUANG", "庄家小光", -2)
        } else {
            ("ZHUANG_PASS", "庄家过庄", -1)
        };
        let dealer = self.dealer_seat as usize;
        let mut per_seat_delta = [self.base_stake * factor; 4];
        per_seat_delta[dealer] *= -3;
        self.settlement = Some(Settlement {
            grade: grade.into(),
            grade_label: label.into(),
            xian_win: factor > 0,
            xian_score,
            bid_score: self.bid_score,
            delta,
            undercut_mult,
            bottom_points,
            trick_points: self.xian_trick_points,
            base_stake: self.base_stake,
            bottom_cards: (undercut_mult > 0).then(|| self.bottom.clone()),
            surrender: self.surrender,
            early_finish,
            dealer_stayed: factor < 0,
            dealer_seat: self.dealer_seat,
            next_first_bid_seat: (dealer + usize::from(factor > 0)) % 4,
            per_seat_delta,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn grade_boundaries() {
        for (score, grade) in [
            (4, "ZHUANG_DA_GUANG"),
            (5, "ZHUANG_XIAO_GUANG"),
            (30, "ZHUANG_XIAO_GUANG"),
            (31, "ZHUANG_PASS"),
            (59, "ZHUANG_PASS"),
            (60, "XIAN_DOWN_ZHUANG"),
            (100, "XIAN_XIAO_GUANG"),
            (130, "XIAN_DA_GUANG"),
        ] {
            let mut g = Game {
                dealer_seat: 0,
                bid_score: 60,
                xian_trick_points: score,
                base_stake: 10,
                ..Game::default()
            };
            g.finish(false);
            let r = g.settlement.unwrap();
            assert_eq!(r.grade, grade);
            assert_eq!(r.per_seat_delta.iter().sum::<i32>(), 0);
        }
    }
    #[test]
    fn undercut_is_single_for_throws_and_disabled_on_early_finish() {
        for (is_throw, tractor_pairs, pairs, expected) in [
            (false, 0, 0, 1),
            (false, 0, 1, 2),
            (false, 2, 0, 4),
            (true, 3, 1, 1),
        ] {
            let mut g = Game {
                dealer_seat: 0,
                bid_score: 60,
                xian_trick_points: 40,
                base_stake: 10,
                bottom: vec![8, 36],
                last_trick: Some(LastTrick {
                    winner_seat: 1,
                    winner_is_xian: true,
                    trump_win: true,
                    is_throw,
                    tractor_pairs,
                    pairs,
                    points: 0,
                }),
                ..Game::default()
            };
            g.finish(false);
            let r = g.settlement.take().unwrap();
            assert_eq!(r.undercut_mult, expected);
            assert_eq!(r.xian_score, 40 + 20 * expected);
            g.finish(true);
            assert_eq!(g.settlement.unwrap().undercut_mult, 0);
        }
    }
}
