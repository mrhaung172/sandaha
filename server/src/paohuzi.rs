use crate::game::{Cards, Game, Phase, Rule, Settlement};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

fn red(f: i32) -> bool {
    matches!(f % 10, 1 | 6 | 9)
}
fn count(h: &[i32], f: i32) -> usize {
    h.iter().filter(|&&c| c == f).count()
}
fn subtract(h: &[i32], cards: &[i32]) -> Option<Cards> {
    let mut rest = h.to_vec();
    for c in cards {
        rest.remove(rest.iter().position(|a| a == c)?);
    }
    Some(rest)
}
// 只在进程内按原规则顺序生成一次。吃牌选项的下标也用于事件重放。
fn phrases(face: i32) -> &'static [[i32; 3]] {
    static TABLE: std::sync::LazyLock<[Vec<[i32; 3]>; 20]> = std::sync::LazyLock::new(|| {
        std::array::from_fn(|index| {
            let f = index as i32;
            let base = f / 10 * 10;
            let mut options: Vec<_> = (base.max(f - 2)..=f.min(base + 7))
                .map(|i| [i, i + 1, i + 2])
                .collect();
            if red(f) {
                options.push([base + 1, base + 6, base + 9]);
            }
            let x = f % 10;
            options.extend([[x, x, x + 10], [x, x + 10, x + 10]]);
            options
        })
    });
    &TABLE[face as usize]
}

// 搜索分支只复制 20 个计数，形成有效门子后才分配牌组。
type Counts = [u8; 20];
fn counts(hand: &[i32]) -> Counts {
    let mut result = [0; 20];
    for &c in hand {
        result[c as usize] += 1;
    }
    result
}
fn take(mut rest: Counts, cards: &[i32]) -> Option<Counts> {
    for &c in cards {
        let n = &mut rest[c as usize];
        *n = n.checked_sub(1)?;
    }
    Some(rest)
}
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
enum Kind {
    Chi,
    Peng,
    Kan,
    Wei,
    Pao,
    Ti,
    Pair,
}
use Kind::*;
#[derive(Clone, PartialEq, Serialize, Deserialize)]
struct Meld {
    kind: Kind,
    cards: Cards,
}
fn points(groups: &[Meld]) -> i32 {
    groups
        .iter()
        .map(|m| {
            let b = m.cards[0] / 10;
            match m.kind {
                Chi if m.cards == [10 * b, 10 * b + 1, 10 * b + 2]
                    || m.cards == [10 * b + 1, 10 * b + 6, 10 * b + 9] =>
                {
                    3 + 3 * b
                }
                Peng => 1 + 2 * b,
                Wei | Kan => 3 + 3 * b,
                Pao => 6 + 3 * b,
                Ti => 9 + 3 * b,
                _ => 0,
            }
        })
        .sum()
}
fn visible(groups: &[Meld]) -> Vec<Meld> {
    groups
        .iter()
        .cloned()
        .map(|mut m| {
            if m.kind == Wei {
                m.cards[1..].fill(-1);
            }
            m
        })
        .collect()
}
fn split(rest: Counts, path: &mut Vec<Meld>, pair: bool, own: bool, best: &mut Vec<Meld>) {
    let Some(first) = rest.iter().position(|&n| n > 0) else {
        let score = points(path);
        if !pair && score >= 6 && score > points(best) {
            best.clone_from(path);
        }
        return;
    };
    let f = first as i32;
    let mut visit = |kind: Kind, cards: &[i32]| {
        if let Some(next) = take(rest, cards) {
            path.push(Meld {
                kind,
                cards: cards.to_vec(),
            });
            split(next, path, pair && kind != Pair, own, best);
            path.pop();
        }
    };
    if pair && rest[first] >= 2 {
        visit(Pair, &[f; 2]);
    }
    if rest[first] == 3 {
        visit(if own { Wei } else { Peng }, &[f; 3]);
    }
    for phrase in phrases(f) {
        if phrase[0] == f {
            visit(Chi, phrase);
        }
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Choice {
    action: String,
    cards: Cards,
}
fn choice(action: &str, cards: Cards) -> Choice {
    Choice {
        action: action.into(),
        cards,
    }
}
fn action(a: &str) -> Choice {
    choice(a, vec![])
}
#[derive(Clone, Serialize, Deserialize)]
struct Offer {
    seat: usize,
    choices: Vec<Choice>,
}

// 吃牌和比牌一起选择，相同门子按固定次序枚举，避免重复。
fn eat(loose: Counts, face: i32, start: usize, used: &mut Cards, result: &mut Vec<Choice>) {
    if loose[face as usize] == 0 {
        if loose.iter().any(|&n| n > 0) {
            result.push(choice("吃", used.clone()));
        }
        return;
    }
    for (i, p) in phrases(face).iter().enumerate().skip(start) {
        if let Some(rest) = take(loose, p) {
            used.extend(p);
            eat(rest, face, i, used, result);
            used.truncate(used.len() - 3);
        }
    }
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Paohuzi {
    red_black: bool,
    pile: Cards,
    melds: [Vec<Meld>; 4],
    discards: [Cards; 4],
    passed: [Cards; 4],
    pending: Vec<Offer>,
    reserved_eat: Option<Choice>,
    face: i32,
    source: i32,
    drawn: bool,
    last_seat: i32,
    last_action: String,
    last_cards: Cards,
    pub step: i32,
    winner: i32,
    winning: Vec<Meld>,
    score: Option<Value>,
}
impl Paohuzi {
    pub fn start(g: &mut Game, red_black: bool, pile: Cards) -> Self {
        let mut p = Self {
            pile,
            red_black,
            face: -1,
            source: -1,
            last_seat: -1,
            winner: -1,
            ..Self::default()
        };
        p.opening(g);
        p
    }
    fn opening(&mut self, g: &mut Game) {
        for n in 0..4 {
            let seat = (g.dealer_seat as usize + n) % 4;
            let hand = &g.hands[seat];
            if let Some(&c) = hand.iter().find(|&&c| count(hand, c) == 4) {
                self.pending.push(Offer {
                    seat,
                    choices: vec![choice("起提", vec![c])],
                });
                g.turn_seat = seat as i32;
                return;
            }
        }
        self.source = g.dealer_seat;
        self.discard(g, g.dealer_seat as usize, true);
    }
    fn winning_groups(&self, g: &Game, s: usize) -> Vec<Meld> {
        let mut rest = counts(&g.hands[s]);
        let mut path = self.melds[s].clone();
        for (f, n) in rest.iter_mut().enumerate() {
            if *n >= 3 {
                path.push(Meld {
                    kind: if *n == 4 { Ti } else { Kan },
                    cards: vec![f as i32; *n as usize],
                });
                *n = 0;
            }
        }
        if self.face >= 0 {
            rest[self.face as usize] += 1;
        }
        let pair = path.iter().any(|m| m.cards.len() == 4);
        let mut best = vec![];
        if rest.iter().sum::<u8>() as usize + path.len() * 3 + usize::from(pair) == 15 {
            split(
                rest,
                &mut path,
                pair,
                self.drawn && self.source == s as i32,
                &mut best,
            );
        }
        best
    }
    pub fn automatic(&self) -> Option<i64> {
        let offer = self.pending.first()?;
        if offer.choices.len() != 1 {
            return None;
        }
        match offer.choices[0].action.as_str() {
            "摸牌" => Some(1200),
            "起提" | "偎" | "提" | "跑" => Some(750),
            _ => None,
        }
    }
    pub fn view(&self, s: usize) -> Value {
        self.update(s, None)
    }
    pub fn update(&self, s: usize, previous: Option<&Self>) -> Value {
        let auto = self.automatic();
        let choices = self
            .pending
            .first()
            .filter(|o| o.seat == s && auto.is_none())
            .map_or(&[][..], |o| o.choices.as_slice());
        let hidden = self.source != s as i32
            && self
                .pending
                .first()
                .is_some_and(|o| o.choices[0].action == "偎");
        let last = if self.last_action == "偎" {
            json!([self.last_cards[0], -1, -1])
        } else {
            json!(self.last_cards)
        };
        let mut view = json!({"step":self.step,"remaining":self.pile.len(),"points":points(&self.melds[s]),"face":if hidden{-2}else{self.face},
            "source":self.source,"drawn":self.drawn,"autoDraw":auto==Some(1200),"autoAction":auto.is_some(),"lastSeat":self.last_seat,
            "lastAction":self.last_action,"choices":choices});
        view["lastCards"] = last;
        if previous.is_none_or(|p| p.melds != self.melds) {
            view["melds"] = json!(self.melds.each_ref().map(|m| visible(m)));
        }
        if previous.is_none_or(|p| p.discards != self.discards) {
            view["discards"] = json!(self.discards);
        }
        if previous.is_none() {
            view["winner"] = json!(self.winner);
            view["winning"] = json!(visible(&self.winning));
            view["score"] = json!(self.score);
        }
        view
    }
    pub fn auto_choice(&self, g: &Game) -> usize {
        let choices = &self.pending[0].choices;
        if choices[0].action != "出牌" {
            return 0;
        }
        choices
            .iter()
            .enumerate()
            .min_by_key(|(_, c)| {
                let f = c.cards[0];
                2 * i32::from(red(f))
                    + g.hands[g.turn_seat as usize]
                        .iter()
                        .map(|&x| {
                            if x == f {
                                8
                            } else if x / 10 == f / 10 && (x - f).abs() <= 2 {
                                2
                            } else {
                                0
                            }
                        })
                        .sum::<i32>()
            })
            .unwrap()
            .0
    }
    fn discard(&mut self, g: &mut Game, seat: usize, check_hu: bool) {
        let mut choices = vec![];
        if check_hu && !self.winning_groups(g, seat).is_empty() {
            choices.push(action("胡"));
        }
        let h = &g.hands[seat];
        for (i, &f) in h.iter().enumerate() {
            if !h[..i].contains(&f) && count(h, f) < 3 {
                choices.push(choice("出牌", vec![f]));
            }
        }
        if choices.is_empty() {
            self.next_draw(g, seat);
            return;
        }
        self.pending.push(Offer { seat, choices });
        g.turn_seat = seat as i32;
    }
    fn reveal(&mut self, g: &mut Game, s: usize, face: i32, draw: bool) {
        self.face = face;
        self.source = s as i32;
        self.drawn = draw;
        let has = |i: usize, k| {
            self.melds[i]
                .iter()
                .any(|m| m.kind == k && m.cards[0] == face)
        };
        if draw {
            let n = count(&g.hands[s], face);
            let wei = has(s, Wei);
            if n >= 2 || wei {
                self.pending.push(Offer {
                    seat: s,
                    choices: vec![action(if n == 3 || wei { "提" } else { "偎" })],
                });
                g.turn_seat = s as i32;
                return;
            }
        }
        let start = usize::from(!draw);
        for i in start..4 {
            let seat = (s + i) % 4;
            if !self.winning_groups(g, seat).is_empty() {
                self.pending.push(Offer {
                    seat,
                    choices: vec![action("胡"), action("过")],
                });
            }
        }
        let after_hu = self.pending.len();
        for i in start..4 {
            let seat = (s + i) % 4;
            let h = &g.hands[seat];
            let n = count(h, face);
            if n == 3 || has(seat, Wei) || (draw && has(seat, Peng)) {
                self.pending.insert(
                    after_hu,
                    Offer {
                        seat,
                        choices: vec![action("跑")],
                    },
                );
                break;
            }
            if self.passed[seat].contains(&face) || (i > 1 && n != 2) {
                continue;
            }
            let mut loose = counts(h);
            for n in &mut loose {
                if *n >= 3 {
                    *n = 0;
                }
            }
            let mut choices = vec![];
            let peng = n == 2 && loose.iter().sum::<u8>() > 2;
            if peng {
                choices.push(action("碰"));
            }
            if i <= 1 {
                loose[face as usize] += 1;
                eat(loose, face, 0, &mut vec![], &mut choices);
            }
            if !choices.is_empty() {
                choices.push(action("过"));
                self.pending.insert(
                    if peng { after_hu } else { self.pending.len() },
                    Offer { seat, choices },
                );
            }
        }
        if self.pending.is_empty() {
            self.next_draw(g, s)
        } else {
            g.turn_seat = self.pending[0].seat as i32
        }
    }
    fn next_draw(&mut self, g: &mut Game, after: usize) {
        if self.face >= 0 {
            self.discards[self.source as usize].push(self.face)
        } else {
            self.source = -1
        }
        self.face = -1;
        if self.pile.is_empty() {
            self.finish(g, -1);
            return;
        }
        let seat = (after + 1) % 4;
        g.turn_seat = seat as i32;
        self.pending.push(Offer {
            seat,
            choices: vec![action("摸牌")],
        });
    }
    fn finish(&mut self, g: &mut Game, winner: i32) {
        self.winner = winner;
        let mut r = Settlement {
            base_stake: g.base_stake,
            dealer_seat: g.dealer_seat,
            next_first_bid_seat: if winner < 0 {
                (g.dealer_seat as usize + 1) % 4
            } else {
                winner as usize
            },
            dealer_stayed: winner == g.dealer_seat,
            xian_win: winner >= 0 && winner != g.dealer_seat,
            grade: "PAOHUZI_DRAW".into(),
            grade_label: "荒庄".into(),
            ..Settlement::default()
        };
        if winner >= 0 {
            let s = winner as usize;
            let own = self.drawn && self.source == winner;
            self.winning = self.winning_groups(g, s);
            let reds = self
                .winning
                .iter()
                .flat_map(|m| &m.cards)
                .filter(|&&c| red(c))
                .count();
            let payer = if !self.drawn && self.source != winner {
                self.source
            } else {
                -1
            };
            let huxi = points(&self.winning);
            let units = 1 + (huxi - 6) / 3;
            let (multiplier, pattern) = match (self.red_black, reds) {
                (true, 0) => (5, "黑胡"),
                (true, 1) => (3, "一点红"),
                (true, 10..) => (4, "大红"),
                (true, 8..=9) => (2, "小红"),
                _ => (1, "平胡"),
            };
            let each = g.base_stake * units * multiplier * if own { 2 } else { 1 };
            if payer >= 0 {
                r.per_seat_delta[payer as usize] = -3 * each
            } else {
                r.per_seat_delta.fill(-each)
            }
            r.per_seat_delta[s] = 3 * each;
            r.xian_score = huxi;
            r.grade = "PAOHUZI_WIN".into();
            r.grade_label = if own {
                format!("自摸 · {pattern}")
            } else {
                pattern.into()
            };
            self.score = Some(
                json!({"huxi":huxi,"units":units,"reds":reds,"pattern":pattern,"multiplier":multiplier,"selfDraw":own,"payer":payer,"delta":r.per_seat_delta}),
            );
        }
        g.settlement = Some(r);
        g.phase = Phase::Finished;
        g.turn_seat = -1;
    }
    fn act(&mut self, g: &mut Game, mut s: usize, version: i32, index: usize) -> Rule {
        if g.phase != Phase::Playing || g.turn_seat != s as i32 {
            return Err((30001, "不在你的回合"));
        }
        let choices = &self.pending[0].choices;
        if self.step != version || index >= choices.len() {
            return Err((30009, "当前操作已变化"));
        }
        let mut mv = choices[index].clone();
        self.step += 1;
        if mv.action == "吃" && self.drawn && self.source != s as i32 && self.pending.len() > 1 {
            self.reserved_eat = Some(mv);
            self.pending.remove(0);
            g.turn_seat = self.source;
            return Ok(());
        }
        self.last_seat = s as i32;
        self.last_action.clone_from(&mv.action);
        self.last_cards.clear();
        if mv.action == "过" {
            if choices.iter().any(|c| c.action == "碰" || c.action == "吃") {
                self.passed[s].push(self.face);
            }
            self.pending.remove(0);
            if let Some(next) = self.pending.first() {
                g.turn_seat = next.seat as i32;
                return Ok(());
            }
            let Some(reserved) = self.reserved_eat.take() else {
                self.next_draw(g, self.source as usize);
                return Ok(());
            };
            s = (self.source as usize + 1) % 4;
            mv = reserved;
            self.last_seat = s as i32;
            self.last_action.clone_from(&mv.action);
        }
        self.reserved_eat = None;
        self.pending.clear();
        let hand = &mut g.hands[s];
        let table = &mut self.melds[s];
        match mv.action.as_str() {
            "起提" => {
                let f = mv.cards[0];
                self.last_cards = vec![f; 4];
                hand.retain(|&x| x != f);
                if !table.is_empty() {
                    hand.push(self.pile.remove(0));
                    hand.sort_unstable();
                }
                table.push(Meld {
                    kind: Ti,
                    cards: self.last_cards.clone(),
                });
                self.opening(g);
            }
            "出牌" => {
                let f = mv.cards[0];
                self.last_cards = mv.cards;
                hand.remove(hand.iter().position(|&x| x == f).unwrap());
                self.passed[s].push(f);
                self.reveal(g, s, f, false);
            }
            "摸牌" => {
                let c = self.pile.remove(0);
                self.reveal(g, s, c, true);
            }
            "胡" => {
                if self.face >= 0 {
                    self.last_cards.push(self.face);
                }
                self.finish(g, s as i32);
            }
            "吃" => {
                let used = subtract(&mv.cards, &[self.face]).unwrap();
                *hand = subtract(hand, &used).unwrap();
                self.last_cards = mv.cards;
                table.extend(self.last_cards.as_chunks::<3>().0.iter().map(|cards| Meld {
                    kind: Chi,
                    cards: cards.to_vec(),
                }));
                self.face = -1;
                self.discard(g, s, false);
            }
            a => {
                let kind = match a {
                    "碰" => Peng,
                    "跑" => Pao,
                    "提" => Ti,
                    "偎" => Wei,
                    _ => unreachable!(),
                };
                let quad = matches!(kind, Pao | Ti);
                self.last_cards = vec![self.face; if quad { 4 } else { 3 }];
                hand.retain(|&x| x != self.face);
                if quad {
                    table.retain(|m| !matches!(m.kind, Peng | Wei) || m.cards[0] != self.face);
                }
                table.push(Meld {
                    kind,
                    cards: self.last_cards.clone(),
                });
                self.face = -1;
                if quad && table.iter().filter(|m| m.cards.len() == 4).count() > 1 {
                    if !self.winning_groups(g, s).is_empty() {
                        self.pending.push(Offer {
                            seat: s,
                            choices: vec![action("胡"), action("过")],
                        });
                        g.turn_seat = s as i32;
                    } else {
                        self.next_draw(g, s);
                    }
                } else {
                    self.discard(g, s, kind != Peng);
                }
            }
        }
        Ok(())
    }
}
impl Game {
    pub fn phz_action(&mut self, s: usize, step: i32, index: usize) -> Rule {
        let mut p = self.paohuzi.take().ok_or((20005, "当前不是这局跑胡子"))?;
        let result = p.act(self, s, step, index);
        self.paohuzi = Some(p);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn eat_requires_bi_and_a_discard() {
        let mut ways = vec![];
        eat(counts(&[1, 1, 0, 2, 8]), 1, 0, &mut vec![], &mut ways);
        assert!(ways.is_empty());
        eat(counts(&[1, 1, 0, 2, 6, 9]), 1, 0, &mut vec![], &mut ways);
        assert!(ways.is_empty());
        eat(counts(&[1, 1, 0, 2, 6, 9, 8]), 1, 0, &mut vec![], &mut ways);
        assert_eq!(ways.len(), 1);
        assert_eq!(ways[0].cards.len(), 6);
    }
    #[test]
    fn wei_is_private_and_all_three_red_cards_score() {
        let mut g = Game::deal(2, 1, 1, 21, Some(true));
        g.hands[2] = vec![0, 0, 0, 1, 1, 1, 6, 6, 6, 9, 9, 9, 11, 11];
        let mut p = Paohuzi {
            red_black: true,
            ..Paohuzi::default()
        };
        p.reveal(&mut g, 2, 11, true);
        assert_eq!(p.view(1)["face"], -2);
        assert_eq!(p.automatic(), Some(750));
        p.act(&mut g, 2, 0, 0).unwrap();
        assert_eq!(p.view(2)["points"], 6);
        assert_eq!(p.view(1)["lastCards"], json!([11, -1, -1]));
        assert!(p.act(&mut g, 2, 0, 0).is_err());
        p.act(&mut g, 2, 1, 0).unwrap();
        let view = p.view(1);
        assert_eq!(view["score"]["huxi"], 18);
        assert_eq!(view["score"]["reds"], 12);
        assert_eq!(view["score"]["pattern"], "大红");
        assert_eq!(view["winning"][0]["cards"], json!([11, -1, -1]));
        assert_eq!(g.settlement.unwrap().per_seat_delta, [-40, -40, 120, -40]);
    }
    #[test]
    fn hu_has_priority_and_only_discarder_pays() {
        let mut g = Game::deal(0, 1, 1, 21, Some(false));
        g.hands = [
            vec![8],
            vec![2, 3, 4, 4, 5, 14, 19],
            vec![0, 0, 0, 1, 1, 1, 3, 5, 10, 10, 10, 11, 11, 11],
            vec![7, 8],
        ];
        let mut p = Paohuzi::default();
        p.reveal(&mut g, 0, 4, false);
        assert_eq!(g.turn_seat, 2);
        assert_eq!(p.view(2)["choices"][0]["action"], "胡");
        p.act(&mut g, 2, 0, 0).unwrap();
        let d = g.settlement.unwrap().per_seat_delta;
        assert!(d[2] > 0);
        assert_eq!(d, [-d[2], 0, d[2], 0]);
    }
    #[test]
    fn reserved_eat_survives_restore() {
        let mut g = Game::deal(0, 1, 1, 21, Some(true));
        g.hands = [
            vec![3, 5, 8],
            vec![2, 3, 4, 4, 5, 14, 19],
            vec![0, 1],
            vec![7, 8],
        ];
        let mut p = Paohuzi::default();
        p.reveal(&mut g, 0, 4, true);
        assert_eq!(p.view(1)["choices"][0]["action"], "碰");
        assert_eq!(p.view(1)["choices"][1]["action"], "吃");
        p.act(&mut g, 1, 0, 1).unwrap();
        assert_eq!(g.turn_seat, 0);
        let mut restored: Paohuzi = serde_json::from_value(json!(p)).unwrap();
        restored.act(&mut g, 0, 1, 1).unwrap();
        assert_eq!(g.turn_seat, 1);
        assert_eq!(restored.melds[1].len(), 2);
    }
}
