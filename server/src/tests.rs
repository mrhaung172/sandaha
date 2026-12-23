use crate::cards::total;
use crate::game::{Game, Phase};

#[test]
fn complete_rounds_resume_and_balance() {
    for phz in [None, Some(true), Some(false)] {
        for seed in 0..80 {
            let mut g = Game::deal(seed as usize % 4, 1, 5, seed, phz);
            if phz.is_none() {
                assert_eq!(
                    g.hands.iter().map(|h| total(h)).sum::<i32>() + total(&g.bottom),
                    200
                );
            }
            let mut steps = 0;
            while g.phase != Phase::Finished {
                steps += 1;
                assert!(steps < 250);
                if steps % 17 == 0 {
                    let snapshot = serde_json::to_vec(&g).unwrap();
                    g = serde_json::from_slice(&snapshot).unwrap();
                    assert_eq!(snapshot, serde_json::to_vec(&g).unwrap());
                }
                let s = g.actor() as usize;
                match g.phase {
                    Phase::Bidding => g.bid(s, g.choose_bid(s)),
                    Phase::DeclareTrump => g.declare(
                        s,
                        if seed % 3 == 0 {
                            "NONE"
                        } else {
                            g.choose_trump(s)
                        },
                    ),
                    Phase::BuryBottom => g.bury(s, g.choose_bury(s)),
                    Phase::Playing => {
                        if let Some(p) = &g.paohuzi {
                            let index = p.auto_choice(&g);
                            for i in 0..4 {
                                let view = p.view(i);
                                if i != s || p.automatic().is_some() {
                                    assert_eq!(view["choices"], serde_json::json!([]));
                                }
                                for group in view["melds"]
                                    .as_array()
                                    .unwrap()
                                    .iter()
                                    .flat_map(|v| v.as_array().unwrap())
                                {
                                    if group["kind"] == "WEI" {
                                        assert_eq!(group["cards"][1], -1);
                                        assert_eq!(group["cards"][2], -1);
                                    }
                                }
                            }
                            g.phz_action(s, p.step, index)
                        } else {
                            let cards = g.choose_play(s);
                            let hint = g.hint(s);
                            assert!(cards.iter().all(|id| {
                                hint["selectable"]
                                    .as_array()
                                    .unwrap()
                                    .iter()
                                    .any(|v| v == id)
                            }));
                            g.play(s, cards)
                        }
                    }
                    Phase::Finished => unreachable!(),
                }
                .unwrap();
            }
            let r = g.settlement.unwrap();
            assert_eq!(r.per_seat_delta.iter().sum::<i32>(), 0);
            assert!(r.next_first_bid_seat < 4);
            if phz.is_some() {
                assert!(r.xian_score >= 6 || r.grade == "PAOHUZI_DRAW");
            } else if !r.early_finish {
                assert_eq!(
                    g.xian_trick_points + g.zhuang_trick_points + total(&g.bottom),
                    200
                );
            }
        }
    }
}
#[test]
fn bid_bury_and_surrender() {
    let mut g = Game::deal(0, 1, 10, 42, None);
    g.hands[0] = vec![18, 19, 20, 21, 88, 89, 90];
    assert!(g.bid(0, 0).is_err());
    assert!(g.bid(0, 75).is_err());
    g.bid(0, 70).unwrap();
    g.bid(1, 60).unwrap();
    g.bid(2, 0).unwrap();
    g.bid(3, 0).unwrap();
    g.bid(0, 0).unwrap();
    assert_eq!(g.dealer_seat, 1);
    g.declare(1, "HEART").unwrap();
    assert!(g.bury(1, vec![g.hands[1][0]; 8]).is_err());
    assert_eq!(g.hands[1].len(), 29);
    g.bury(1, g.choose_bury(1)).unwrap();
    g.surrender(1).unwrap();
    assert_eq!(g.settlement.unwrap().per_seat_delta, [10, -30, 10, 10]);
}
#[test]
fn throw_does_not_reveal_whether_defenders_hold_a_higher_pair() {
    let mut room = full_room("sandaha", 8);
    let g = &mut room.game;
    g.phase = Phase::Playing;
    g.trump = Some("NONE".into());
    g.turn_seat = 0;
    g.dealer_seat = 0;
    g.leader_seat = 0;
    g.hands = [
        vec![42, 43, 90, 22],
        vec![88, 89, 45, 46],
        vec![23, 24, 25, 26],
        vec![60, 61, 62, 63],
    ];
    // 庄家用一对七加大王试小王对。只把两张小王从一家手里分到两家。
    let mut split = room.clone();
    split.game.hands[1][1] = 23;
    split.game.hands[2][0] = 89;
    let original = room.snapshot(0);
    for r in [&mut room, &mut split] {
        assert_eq!(r.snapshot(0), original);
        let mut out = Changes::default();
        for cards in [vec![42, 43, 90], vec![90, 42], vec![90, 43, 42]] {
            let result = r.command(1, 1104, &json!({"cardIds":cards}), &mut out);
            assert_eq!(result.unwrap_err(), (30010, "三家报副后庄家才能甩主"));
            assert!(out.messages.is_empty() && out.events.is_empty());
            assert_eq!(r.snapshot(0), original);
        }
        r.command(1, 1104, &json!({"cardIds":[42,43]}), &mut out)
            .unwrap();
        assert_eq!(r.game.current_trick[0].card_ids, [42, 43]);
    }
}

#[test]
fn only_dealer_may_throw_trumps_after_all_three_reports() {
    let mut g = Game::deal(2, 1, 5, 10, None);
    g.phase = Phase::Playing;
    g.trump = Some("SPADE".into());
    g.dealer_seat = 2;
    g.leader_seat = 2;
    g.turn_seat = 2;
    g.trick_no = 1;
    g.bid_score = 80;
    g.hands = [
        vec![23, 25, 27, 29, 31],
        vec![44, 45, 46, 47, 48],
        vec![90, 0, 3, 22, 24],
        vec![66, 67, 68, 69, 70],
    ];
    // 三家实际都无主，但尚未公开报副，不能提前甩。
    assert_eq!(g.play(2, vec![0, 3]).unwrap_err().0, 30010);
    g.play(2, vec![90]).unwrap();
    for (s, card) in [(3, 66), (0, 23), (1, 44)] {
        g.play(s, vec![card]).unwrap();
    }
    assert_eq!(g.baofu_seats().collect::<Vec<_>>(), [3, 0, 1]);
    assert_eq!(g.play(2, vec![22, 24]).unwrap_err().0, 30010);
    g.play(2, vec![0, 3]).unwrap();
    assert!(g.current_trick[0].pattern.as_ref().unwrap().is_throw);
    g.play(3, vec![67, 68]).unwrap();
    g.play(0, vec![25, 27]).unwrap();
    g.play(1, vec![45, 46]).unwrap();
    assert_eq!(g.history.last().unwrap().winner_seat, 2);
}

#[test]
fn defender_cannot_throw_even_unbeatable_trumps() {
    let mut g = Game::deal(0, 1, 5, 10, None);
    g.phase = Phase::Playing;
    g.trump = Some("HEART".into());
    g.dealer_seat = 0;
    g.turn_seat = 1;
    g.hands = [
        vec![0, 1, 2, 3],
        vec![88, 89, 90, 91],
        vec![44, 45, 46, 47],
        vec![66, 67, 68, 69],
    ];
    assert_eq!(g.play(1, vec![90, 91, 88]).unwrap_err().0, 30010);
    g.play(1, vec![88, 89, 90, 91]).unwrap();
    assert_eq!(
        g.current_trick[0].pattern.as_ref().unwrap().tractor_pairs,
        2
    );
}

#[test]
fn invalid_throw_follow_and_trump_kill() {
    let mut g = Game::deal(0, 1, 1, 10, None);
    g.phase = Phase::Playing;
    g.turn_seat = 0;
    g.trump = Some("SPADE".into());
    g.hands = [
        vec![0, 3, 22, 23],
        vec![4, 5, 24, 25],
        vec![6, 7, 11, 13],
        vec![26, 28, 29, 30],
    ];
    assert_eq!(g.play(0, vec![0, 3]).unwrap_err().0, 30010);
    assert_eq!(g.hands[0].len(), 4);
    assert_eq!(g.turn_seat, 0);
    g.play(0, vec![22, 23]).unwrap();
    assert!(g.play(1, vec![4, 5]).is_err());
    g.play(1, vec![24, 25]).unwrap();
    g.play(2, vec![6, 7]).unwrap();
    assert_eq!(g.current_trick[2].kind, 1);
    assert_eq!(g.play(3, vec![26, 30]).unwrap_err().0, 30009);
    g.play(3, vec![28, 29]).unwrap();
    assert_eq!(g.history[0].winner_seat, 2);
}

use crate::room::{Changes, Room, Status};
use serde_json::json;

fn full_room(kind: &str, rounds: i32) -> Room {
    let mut r = Room::new(&json!({"gameType":kind,"totalRounds":rounds})).unwrap();
    for uid in 1..=4 {
        r.join(uid, &format!("玩家{uid}")).unwrap();
        if uid > 1 {
            r.command(uid, 1004, &json!({}), &mut Changes::default())
                .unwrap();
        }
    }
    r.command(1, 1008, &json!({}), &mut Changes::default())
        .unwrap();
    r
}
#[test]
fn ownership_and_ready_checks() {
    let mut r = Room::new(&json!({})).unwrap();
    let mut out = Changes::default();
    r.join(1, "甲").unwrap();
    r.join(2, "乙").unwrap();
    assert!(r.command(1, 1008, &json!({}), &mut out).is_err());
    r.leave(1, false, &mut out);
    r.join(3, "丙").unwrap();
    assert_eq!(r.owner_user_id, 2);
    assert_eq!(r.seats[0].seat, 0);
    assert!(!r.seats[0].ready);
    assert!(r.command(3, 1013, &json!({}), &mut out).is_err());
    assert!(r.command(3, 1006, &json!({"seat":1}), &mut out).is_err());
    r.command(2, 1006, &json!({"seat":0}), &mut out).unwrap();
    assert!(r.seat(3).is_none());
}
#[test]
fn idle_deadline_does_not_play_for_online_humans() {
    let mut r = full_room("sandaha", 8);
    let s = r.game.actor() as usize;
    let mut out = Changes::default();
    r.deadline = 1;
    r.tick(&mut out).unwrap();
    assert_eq!(r.auto_at, 0);
    assert!(out.events.is_empty());
    let uid = r.seats[s].user_id;
    r.leave(uid, true, &mut out);
    assert!((119000..=120000).contains(&(r.next_wake() - crate::now())));
    r.command(uid, 1106, &json!({"auto":true}), &mut out)
        .unwrap();
    assert!(r.auto_at > 0);
    r.connect(uid, &mut out).unwrap();
    assert_eq!(r.auto_at, 0);
    assert_eq!(r.game.trustee[s], 0);
    assert!(r.deadline > crate::now());
}
#[test]
fn private_hands_big_calls_and_recovery() {
    let mut r = full_room("sandaha", 8);
    let mut out = Changes::default();
    let dealer = r.game.first_bid_seat;
    let other = (dealer + 1) % 4;
    let uid = r.seats[dealer].user_id;
    r.command(uid, 1101, &json!({"score":5}), &mut out).unwrap();
    assert_eq!(r.snapshot(dealer)["hand"].as_array().unwrap().len(), 29);
    assert!(r.snapshot(other).get("bottom").is_none());
    r.command(uid, 1102, &json!({"trump":"NONE"}), &mut out)
        .unwrap();
    r.command(
        uid,
        1103,
        &json!({"cardIds":r.game.choose_bury(dealer)}),
        &mut out,
    )
    .unwrap();
    let call = json!({"trickNo":1,"gameId":r.game.game_id});
    let defender = r.seats[other].user_id;
    assert!(r.command(defender, 1107, &call, &mut out).is_err());
    r.command(
        uid,
        1104,
        &json!({"cardIds":[r.game.hands[dealer][0]]}),
        &mut out,
    )
    .unwrap();
    r.command(defender, 1107, &call, &mut out).unwrap();
    r.command(defender, 1107, &call, &mut out).unwrap();
    assert_eq!(
        out.messages
            .iter()
            .filter(|(_, cmd, _)| *cmd == 2027)
            .count(),
        3
    );
    assert!(r.snapshot(dealer).get("bigCalls").is_none());
    let bytes = crate::db::gzip(&r).unwrap();
    let restored: Room = serde_json::from_reader(flate2::read::GzDecoder::new(&bytes[..])).unwrap();
    assert_eq!(restored.snapshot(other)["bigCalls"], json!([other]));
    assert!(!restored.online());
}
#[test]
fn dealer_draws_trumps_and_each_defender_reports_once() {
    let mut r = full_room("sandaha", 8);
    r.game.phase = Phase::Playing;
    r.game.trump = Some("SPADE".into());
    r.game.dealer_seat = 0;
    r.game.turn_seat = 0;
    r.game.leader_seat = 0;
    r.game.trick_no = 1;
    r.game.bid_score = 80;
    r.game.hands = [
        vec![90, 91, 2, 4],
        vec![20, 24, 26, 28],
        vec![88, 89, 44, 46],
        vec![66, 68, 70, 72],
    ];
    let mut out = Changes::default();
    r.command(1, 1104, &json!({"cardIds":[90]}), &mut out)
        .unwrap();
    assert!(
        r.command(2, 1104, &json!({"cardIds":[24]}), &mut out)
            .is_err()
    );
    assert_eq!(r.snapshot(0)["baofuSeats"], json!([]));

    // 托管跟掉最后一张主牌，庄家和三位闲家看到同一条报副。
    r.game.trustee[1] = 1;
    r.auto_at = 1;
    r.tick(&mut out).unwrap();
    for seat in 0..4 {
        let v = r.snapshot(seat);
        assert_eq!(v["baofuSeats"], json!([1]));
        assert_eq!(v["currentTrick"][1]["baofu"], true);
    }
    r.command(3, 1104, &json!({"cardIds":[88]}), &mut out)
        .unwrap();
    r.command(4, 1104, &json!({"cardIds":[66]}), &mut out)
        .unwrap();
    let bytes = crate::db::gzip(&r).unwrap();
    let mut restored: Room =
        serde_json::from_reader(flate2::read::GzDecoder::new(&bytes[..])).unwrap();
    assert_eq!(restored.snapshot(0)["baofuSeats"], json!([1, 3]));
    assert_eq!(restored.game.play(0, vec![2, 4]).unwrap_err().0, 30010);
    assert_eq!(
        restored.snapshot(0)["history"][0]["plays"][3]["baofu"],
        true
    );
    for (user, card) in [(1, 91), (2, 24), (3, 89), (4, 68)] {
        restored
            .command(user, 1104, &json!({"cardIds":[card]}), &mut out)
            .unwrap();
    }
    let reports: Vec<_> = out
        .messages
        .iter()
        .filter(|(uid, cmd, data)| *uid == 0 && *cmd == 2021 && data["baofu"] == true)
        .map(|(_, _, data)| data["seat"].as_u64().unwrap())
        .collect();
    assert_eq!(reports, [1, 3, 2]);
    assert_eq!(restored.snapshot(2)["baofuSeats"], json!([1, 3, 2]));
    assert_eq!(Game::deal(0, 2, 1, 1, None).baofu_seats().count(), 0);
}

#[test]
fn baofu_handles_pairs_mixed_follow_and_constant_trumps() {
    let mut g = Game::deal(0, 1, 1, 42, None);
    g.phase = Phase::Playing;
    g.trump = Some("NONE".into());
    g.dealer_seat = 0;
    g.turn_seat = 0;
    g.hands = [
        vec![90, 91, 2],
        vec![18, 19, 24],
        vec![20, 26, 28],
        vec![88, 89, 40],
    ];
    g.play(0, vec![90, 91]).unwrap();
    g.play(1, vec![18, 19]).unwrap();
    g.play(2, vec![20, 26]).unwrap();
    g.play(3, vec![88, 89]).unwrap();
    // 无主局的 2 和 7 都是常主，第三位闲家手中还有红桃 2。
    assert_eq!(g.baofu_seats().collect::<Vec<_>>(), [1, 2]);
}

#[test]
fn baofu_requires_dealer_leading_trump() {
    for (dealer, lead, rest) in [(2, 90, 22), (1, 90, 22), (0, 22, 44)] {
        let mut g = Game::deal(0, 1, 1, 10, None);
        g.phase = Phase::Playing;
        g.trump = Some("SPADE".into());
        g.dealer_seat = dealer;
        g.turn_seat = 0;
        g.hands[0] = vec![lead, 2];
        g.hands[1] = vec![20, rest];
        g.play(0, vec![lead]).unwrap();
        g.play(1, vec![20]).unwrap();
        assert_eq!(g.baofu_seats().count(), 0);
    }
}

#[test]
fn baofu_is_announced_on_the_actual_follow_even_on_the_last_trick() {
    let mut g = Game::deal(0, 1, 1, 10, None);
    g.phase = Phase::Playing;
    g.trump = Some("SPADE".into());
    g.dealer_seat = 0;
    g.turn_seat = 0;
    g.hands = [vec![90], vec![20], vec![22], vec![44]];

    g.play(0, vec![90]).unwrap();
    assert_eq!(g.baofu_seats().count(), 0);
    g.play(1, vec![20]).unwrap();
    assert_eq!(g.baofu_seats().collect::<Vec<_>>(), [1]);
    // 两位原本无主的闲家在各自第一次垫副时才公开。
    g.play(2, vec![22]).unwrap();
    assert_eq!(g.baofu_seats().collect::<Vec<_>>(), [1, 2]);
    g.play(3, vec![44]).unwrap();
    assert_eq!(g.baofu_seats().collect::<Vec<_>>(), [1, 2, 3]);
}

#[test]
fn match_scores_and_next_dealer() {
    for (kind, rounds) in [("sandaha", 8), ("sandaha", 32), ("paohuzi", 16)] {
        let mut r = full_room(kind, rounds);
        let mut totals = [0; 4];
        for n in 1..=rounds {
            assert_eq!(r.round_no, n);
            let mut out = Changes::default();
            if kind == "sandaha" {
                let uid = r.seats[r.game.first_bid_seat].user_id;
                r.command(uid, 1101, &json!({"score":5}), &mut out).unwrap();
                r.command(uid, 1105, &json!({}), &mut out).unwrap();
            } else {
                for st in &r.seats {
                    r.game.trustee[st.seat] = 1;
                }
                for _ in 0..250 {
                    r.auto_at = 1;
                    out = Changes::default();
                    r.tick(&mut out).unwrap();
                    if r.status != Status::Playing {
                        break;
                    }
                }
            }
            assert!(out.settled);
            let result = r.game.settlement.as_ref().unwrap();
            let next = result.next_first_bid_seat;
            for (s, value) in totals.iter_mut().enumerate() {
                *value += result.per_seat_delta[s];
                assert_eq!(r.seats[s].score, *value);
            }
            if n < rounds {
                assert_eq!(r.status, Status::Settling);
                let data = json!({"gameId":r.game.game_id});
                for uid in 1..=4 {
                    assert_eq!(r.round_no, n);
                    r.command(uid, 1015, &data, &mut out).unwrap();
                }
                assert_eq!(r.game.first_bid_seat, next);
            }
        }
        assert_eq!(r.status, Status::Finished);
        assert_eq!(r.deadline, 0);
    }
}
