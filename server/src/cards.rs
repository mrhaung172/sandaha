use crate::game::{Cards, Game, Rule};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::cmp::Reverse;

pub const SUITS: [&str; 5] = ["NONE", "SPADE", "HEART", "CLUB", "DIAMOND"];

fn rank(id: i32) -> i32 {
    if id >= 88 {
        20 + (id - 88) / 2
    } else {
        [5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 17][(id / 2 % 11) as usize]
    }
}
pub fn points(id: i32) -> i32 {
    match rank(id) {
        5 => 5,
        10 | 13 => 10,
        _ => 0,
    }
}
pub fn total(cards: &[i32]) -> i32 {
    cards.iter().copied().map(points).sum()
}
pub fn constant(id: i32) -> bool {
    rank(id) >= 15
}

#[derive(Clone, Copy)]
pub struct Trump(pub i32);
impl Trump {
    pub fn group(self, c: i32) -> i32 {
        let suit = c / 22 + 1;
        if constant(c) || suit == self.0 {
            0
        } else {
            suit
        }
    }
    fn level(self, c: i32) -> i32 {
        let high = i32::from(self.0 == c / 22 + 1);
        match (self.0, rank(c)) {
            (0, 15) => 0,
            (0, 17) => 1,
            (0, 20) => 2,
            (0, 21) => 3,
            (_, 15) => 9 + high,
            (_, 17) => 11 + high,
            (_, 20) => 13,
            (_, 21) => 14,
            _ => c / 2 % 11,
        }
    }
    fn weight(self, c: i32) -> i32 {
        self.level(c)
            + if self.group(c) != 0 {
                6
            } else if self.0 == 0 {
                97
            } else {
                86
            }
    }
    fn cost(self, c: i32) -> i32 {
        self.weight(c) + 18 * i32::from(self.group(c) == 0) + points(c) * 4
    }

    fn throw_max(self, cards: &[i32], others: impl Iterator<Item = impl AsRef<[i32]>>) -> bool {
        let mut top = [-1; 22];
        for hand in others {
            let h = hand.as_ref();
            let mut paired = [false; 15];
            for &c in h.iter().filter(|&&c| self.group(c) == 0) {
                let l = self.level(c);
                top[1] = top[1].max(l);
                paired[l as usize] |= h.contains(&(c ^ 1));
            }
            let mut run = 0;
            for (l, pair) in paired.into_iter().enumerate() {
                run = if pair { run + 1 } else { 0 };
                for k in 1..=run {
                    top[2 * k] = top[2 * k].max(l as i32);
                }
            }
        }
        let mut pairs = [false; 15];
        for &c in cards {
            let l = self.level(c);
            if !cards.contains(&(c ^ 1)) {
                if top[1] > l {
                    return false;
                }
            } else if c % 2 == 0 {
                if pairs[l as usize] && top[2] > l {
                    return false;
                }
                pairs[l as usize] = true;
            }
        }
        runs(&pairs).all(|(end, len)| top[2 * len] <= end as i32)
    }

    fn pattern(self, cards: &[i32]) -> Pattern {
        let mut paired = [false; 15];
        let mut levels_desc = vec![];
        let mut count = 0;
        for &c in cards {
            let level = self.level(c);
            levels_desc.push(level);
            if c % 2 == 0 && cards.contains(&(c ^ 1)) {
                paired[level as usize] = true;
                count += 1;
            }
        }
        let mut tractor_lengths: Vec<_> =
            runs(&paired).map(|(_, n)| n).filter(|&n| n > 1).collect();
        tractor_lengths.sort_unstable_by_key(|&x| Reverse(x));
        levels_desc.sort_unstable_by_key(|&x| Reverse(x));
        let tractor_pairs = tractor_lengths.iter().sum::<usize>();
        let pairs = count - tractor_pairs;
        let singles = cards.len() - 2 * count;
        Pattern {
            group: self.group(cards[0]),
            cards: cards.len(),
            tractor_pairs,
            pairs,
            singles,
            is_throw: singles + pairs + tractor_lengths.len() > 1,
            tractor_lengths,
            levels_desc,
        }
    }

    // 最多 21 张牌，枚举整对的子集即可。单张不改变连对结构。
    fn best_pairs(self, hand: &[i32], lead: &Pattern) -> Vec<Cards> {
        let pairs: Cards = hand
            .iter()
            .copied()
            .filter(|&c| c % 2 == 0 && hand.contains(&(c ^ 1)))
            .collect();
        let n = pairs.len().min(lead.cards / 2);
        if n == 0 {
            return vec![vec![]];
        }
        let mut best = 0;
        let mut out = vec![];
        for mask in 0..1usize << pairs.len() {
            if mask.count_ones() as usize != n {
                continue;
            }
            let cards: Cards = pairs
                .iter()
                .enumerate()
                .filter(|(i, _)| mask & (1 << i) != 0)
                .flat_map(|(_, &c)| [c, c + 1])
                .collect();
            let score = if lead.tractor_pairs == 0 {
                0
            } else {
                self.pattern(&cards).matched(lead)
            };
            if score > best {
                out.clear();
                best = score;
            }
            if score == best {
                out.push(cards);
            }
        }
        out
    }
}
fn runs(levels: &[bool]) -> impl Iterator<Item = (usize, usize)> + '_ {
    let mut n = 0;
    levels.iter().enumerate().filter_map(move |(i, &pair)| {
        if !pair {
            return None;
        }
        n += 1;
        if levels.get(i + 1) == Some(&true) {
            return None;
        }
        Some((i, std::mem::take(&mut n)))
    })
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pattern {
    pub group: i32,
    cards: usize,
    tractor_lengths: Vec<usize>,
    pub tractor_pairs: usize,
    pub pairs: usize,
    singles: usize,
    pub is_throw: bool,
    levels_desc: Cards,
}
impl Pattern {
    fn matched(&self, lead: &Self) -> usize {
        let mut left = self.tractor_lengths.clone();
        let mut matched = 0;
        for &n in &lead.tractor_lengths {
            if let Some(len) = left.iter_mut().find(|len| **len >= n) {
                *len -= n;
                matched += n;
            }
        }
        matched
    }
    fn covers(&self, lead: &Self) -> bool {
        self.matched(lead) >= lead.tractor_pairs
            && self.tractor_pairs + self.pairs >= lead.tractor_pairs + lead.pairs
    }
    pub fn label(&self) -> String {
        if self.is_throw {
            "甩牌".into()
        } else if self.cards == 1 {
            "单张".into()
        } else if self.pairs == 1 {
            "对子".into()
        } else {
            format!("{}连对", self.tractor_pairs)
        }
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Play {
    pub seat: usize,
    pub card_ids: Cards,
    pub kind: usize,
    pub pattern: Option<Pattern>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub baofu: bool,
}
impl Play {
    fn beats(&self, inc: &Play) -> bool {
        if self.kind >= 2 {
            return false;
        }
        if self.kind != inc.kind {
            return self.kind == 1;
        }
        let (Some(a), Some(b)) = (&self.pattern, &inc.pattern) else {
            return false;
        };
        !b.is_throw
            && a.covers(b)
            && (a.tractor_pairs, a.pairs, &a.levels_desc)
                > (b.tractor_pairs, b.pairs, &b.levels_desc)
    }
}
pub fn winner(plays: &[Play]) -> &Play {
    plays
        .iter()
        .reduce(|a, b| if b.beats(a) { b } else { a })
        .unwrap()
}
impl Game {
    fn trump_ctx(&self) -> Trump {
        Trump(
            SUITS
                .iter()
                .position(|s| Some(*s) == self.trump.as_deref())
                .unwrap_or(0) as i32,
        )
    }
    pub fn lead(&self) -> Option<&Pattern> {
        self.current_trick.first()?.pattern.as_ref()
    }
    pub fn baofu_seats(&self) -> impl Iterator<Item = usize> {
        self.history
            .iter()
            .flat_map(|trick| &trick.plays)
            .chain(&self.current_trick)
            .filter(|play| play.baofu)
            .map(|play| play.seat)
    }
    pub fn hint(&self, s: usize) -> Value {
        let ctx = self.trump_ctx();
        let hand = &self.hands[s];
        let mut selectable = hand.clone();
        let mut mandatory = vec![];
        if let Some(lead) = self.lead() {
            let same: Cards = hand
                .iter()
                .copied()
                .filter(|&c| ctx.group(c) == lead.group)
                .collect();
            if same.len() < lead.cards {
                mandatory = same;
            } else {
                let paired: Cards = same
                    .iter()
                    .copied()
                    .filter(|&c| same.contains(&(c ^ 1)))
                    .collect();
                selectable = if lead.cards % 2 == 1 || paired.len() < lead.cards {
                    same
                } else if lead.tractor_pairs == 0 {
                    paired
                } else {
                    let choices = ctx.best_pairs(&paired, lead);
                    paired
                        .into_iter()
                        .filter(|c| choices.iter().any(|m| m.contains(c)))
                        .collect()
                };
            }
        }
        json!({"selectable":selectable,"mandatory":mandatory,"leadGroup":self.lead().map_or(-1,|p|p.group),"mustPlayCount":self.lead().map_or(0,|p|p.cards)})
    }
    pub fn validate(&self, s: usize, cards: Cards) -> Rule<Play> {
        let ctx = self.trump_ctx();
        let hand = &self.hands[s];
        if cards.is_empty() {
            return Err((30007, "请选择要出的牌"));
        }
        for (i, &c) in cards.iter().enumerate() {
            if !(0..92).contains(&c) {
                return Err((30006, "非法牌"));
            }
            if cards[..i].contains(&c) {
                return Err((30006, "重复出牌"));
            }
            if !hand.contains(&c) {
                return Err((30006, "手牌不存在"));
            }
        }
        let g = ctx.group(cards[0]);
        let single_group = cards.iter().all(|&c| ctx.group(c) == g);
        let mut kind = 0;
        let mut baofu = false;
        let pattern = if let Some(lead) = self.lead() {
            if cards.len() != lead.cards {
                return Err((30007, "出牌张数必须与首家一致"));
            }
            let same: Cards = hand
                .iter()
                .copied()
                .filter(|&c| ctx.group(c) == lead.group)
                .collect();
            // 庄家钓主时，主牌刚好跟完、不够跟或原本无主，都在本手合法打出后报副。
            baofu = lead.group == 0
                && self.current_trick[0].seat as i32 == self.dealer_seat
                && s as i32 != self.dealer_seat
                && same.len() <= lead.cards
                && !self.baofu_seats().any(|seat| seat == s);
            if same.len() < lead.cards {
                if !same.iter().all(|c| cards.contains(c)) {
                    return Err((30008, "手牌中有首门牌时必须先出该门牌"));
                }
                if same.is_empty() && single_group {
                    let p = ctx.pattern(&cards);
                    kind = if g == 0 && p.covers(lead) { 1 } else { 2 };
                    Some(p)
                } else {
                    kind = 3;
                    None
                }
            } else {
                if !single_group || g != lead.group {
                    return Err((30008, "必须跟首家花色"));
                }
                let p = ctx.pattern(&cards);
                // 首家没有连对时只需统计可跟的对子，无需枚举所有选牌组合。
                let valid = if lead.tractor_pairs == 0 {
                    let available = same
                        .iter()
                        .filter(|&&c| c % 2 == 0 && same.contains(&(c ^ 1)))
                        .count();
                    p.tractor_pairs + p.pairs >= available.min(lead.cards / 2)
                } else {
                    let best = &ctx.best_pairs(&same, lead)[0];
                    best.is_empty()
                        || (p.matched(lead), p.pairs + p.tractor_pairs)
                            >= (ctx.pattern(best).matched(lead), best.len() / 2)
                };
                if !valid {
                    return Err((30009, "牌型不符：有拖拉机/对子必须优先出"));
                }
                Some(p)
            }
        } else {
            if !single_group {
                return Err((30008, "所出的牌必须属于同一门"));
            }
            let p = ctx.pattern(&cards);
            if p.is_throw && g != 0 {
                return Err((30010, "仅主牌可以甩牌"));
            }
            if p.is_throw
                && !ctx.throw_max(&cards, (0..4).filter(|&i| i != s).map(|i| &self.hands[i]))
            {
                return Err((30010, "甩牌不成立，请重新选牌"));
            }
            Some(p)
        };
        Ok(Play {
            seat: s,
            card_ids: cards,
            kind,
            pattern,
            baofu,
        })
    }
    pub fn choose_bid(&self, s: usize) -> i32 {
        let hand = &self.hands[s];
        let (trumps, pairs, _, _) = self.strengths(s).max().unwrap();
        let high: i32 = hand
            .iter()
            .map(|&c| match rank(c) {
                14 => 1,
                20 | 21 => 2,
                _ => 0,
            })
            .sum();
        let target = ((80 - (trumps - 5) * 4 - pairs * 4 - high) / 5 * 5).clamp(5, 80);
        if self.forced(s) {
            target.min(70)
        } else if self.current_lowest != 0 && target >= self.current_lowest {
            0
        } else {
            target
        }
    }
    fn strengths(&self, s: usize) -> impl Iterator<Item = (i32, i32, i32, i32)> + '_ {
        let hand = &self.hands[s];
        (1..=4).map(move |suit| {
            let mut n = 0;
            let mut pairs = 0;
            let mut side = 0;
            for &c in hand {
                if Trump(suit).group(c) == 0 {
                    n += 1;
                    if c % 2 == 0 && hand.contains(&(c ^ 1)) {
                        pairs += 1;
                    }
                } else {
                    side += (rank(c) - 12).max(0);
                }
            }
            (n, pairs, side, suit)
        })
    }
    pub fn choose_trump(&self, s: usize) -> &'static str {
        let (_, _, _, suit) = self
            .strengths(s)
            .max_by_key(|&(n, p, h, suit)| (4 * n + 6 * p + h, -suit))
            .unwrap();
        SUITS[suit as usize]
    }
    pub fn choose_bury(&self, s: usize) -> Cards {
        let ctx = self.trump_ctx();
        let mut hand = self.hands[s].clone();
        hand.sort_by_key(|&c| {
            points(c) * 60
                + 40 * i32::from(ctx.group(c) == 0)
                + 25 * i32::from(self.hands[s].contains(&(c ^ 1)))
                + ctx.weight(c)
        });
        hand.truncate(8);
        hand
    }
    pub fn choose_play(&self, s: usize) -> Cards {
        let ctx = self.trump_ctx();
        let hand = &self.hands[s];
        let mut moves = vec![];
        let Some(lead) = self.lead() else {
            for &c in hand {
                moves.push(vec![c]);
                if c % 2 != 0 || !hand.contains(&(c + 1)) {
                    continue;
                }
                let mut run = vec![c, c + 1];
                moves.push(run.clone());
                for lv in ctx.level(c) + 1..=ctx.level(c) + 3 {
                    let Some(&next) = hand.iter().find(|&&id| {
                        ctx.group(id) == ctx.group(c)
                            && ctx.level(id) == lv
                            && hand.contains(&(id ^ 1))
                    }) else {
                        break;
                    };
                    run.extend([next, next ^ 1]);
                    moves.push(run.clone());
                }
            }
            return moves
                .into_iter()
                .min_by_key(|m| {
                    let n = m.len() as i32;
                    m.iter().map(|&c| ctx.cost(c)).sum::<i32>() * 24 / n
                        - if n > 1 { 24 * (9 + 5 * (n / 2 - 1)) } else { 0 }
                })
                .unwrap();
        };
        let (mut same, mut other): (Cards, Cards) = hand
            .iter()
            .copied()
            .partition(|&c| ctx.group(c) == lead.group);
        if same.len() < lead.cards {
            if same.is_empty() && lead.group != 0 {
                let trumps: Cards = hand
                    .iter()
                    .copied()
                    .filter(|&c| ctx.group(c) == 0)
                    .collect();
                if trumps.len() >= lead.cards {
                    same = trumps;
                }
            }
            other.sort_by_key(|&c| {
                (
                    1000 * i32::from(ctx.group(c) == 0) + 50 * points(c) + ctx.weight(c),
                    c,
                )
            });
            let mut discard: Cards = hand
                .iter()
                .copied()
                .filter(|&c| ctx.group(c) == lead.group)
                .collect();
            discard.extend(other.into_iter().take(lead.cards - discard.len()));
            moves.push(discard);
        }
        if same.len() >= lead.cards {
            for mut m in ctx.best_pairs(&same, lead) {
                let left = lead.cards - m.len();
                if left == 1 {
                    for &c in &same {
                        if !m.contains(&c) {
                            let mut a = m.clone();
                            a.push(c);
                            moves.push(a);
                        }
                    }
                } else {
                    let mut extras: Cards =
                        same.iter().copied().filter(|c| !m.contains(c)).collect();
                    extras.sort_by_key(|&c| ctx.cost(c));
                    m.extend(extras.into_iter().take(left));
                    moves.push(m);
                }
            }
        }
        let inc = winner(&self.current_trick);
        let ally = (inc.seat as i32 == self.dealer_seat) == (s as i32 == self.dealer_seat);
        let pot: i32 = self.current_trick.iter().map(|p| total(&p.card_ids)).sum();
        moves
            .into_iter()
            .max_by_key(|m| {
                let score = total(m);
                let p = m
                    .iter()
                    .all(|&c| ctx.group(c) == ctx.group(m[0]))
                    .then(|| ctx.pattern(m));
                let kind = match &p {
                    Some(p) if p.group == lead.group => 0,
                    Some(p) if p.group == 0 && p.covers(lead) => 1,
                    _ => 2,
                };
                let play = Play {
                    seat: s,
                    card_ids: vec![],
                    kind,
                    pattern: p,
                    baofu: false,
                };
                let bonus = if play.beats(inc) {
                    5 * (pot + score) + 10 * i32::from(!ally)
                        - 3 * i32::from(ally && pot + score == 0)
                        - 6 * i32::from(kind == 1)
                } else if ally {
                    4 * score
                } else {
                    -8 * score
                };
                bonus - m.iter().map(|&c| ctx.cost(c)).sum::<i32>()
            })
            .unwrap()
    }
}
