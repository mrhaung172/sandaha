use super::*;
use crate::game::Game;

#[tokio::test]
#[ignore = "写入测试牌局，需要独立的 SANDAHA_TEST_DB_URL"]
async fn replay_after_each_action() -> Result<()> {
    let pool = connect(&env::var("SANDAHA_TEST_DB_URL")?).await?;
    let conn = pool.get().await?;
    for (kind, seed) in [("sandaha", 100), ("paohuzi", 101)] {
        let mut r = Room::new(&json!({"gameType":kind})).unwrap();
        r.room_code = "987654".into();
        for i in 1..=4 {
            r.join(i, "恢复测试").unwrap();
        }
        r.round_no = 1;
        if kind == "sandaha" {
            r.total_rounds = 1;
        }
        r.status = Status::Playing;
        r.round_started_at = now();
        r.game = Game::deal(
            0,
            1,
            r.base_stake,
            seed,
            (kind == "paohuzi").then_some(true),
        );
        r.game.trustee = [1; 4];
        let mut out = Changes::default();
        out.events.push(("DEAL", json!({"seed":seed}), false));
        save(&pool, &mut r, &out).await?;
        let mut replayed = 0;
        while r.status == Status::Playing {
            let mut out = Changes::default();
            r.auto_at = 1;
            r.tick(&mut out).unwrap();
            save(&pool, &mut r, &out).await?;
            let snapshot_seq: i64 = conn
                .query_one(
                    "SELECT event_seq FROM t_room_state WHERE room_id=$1",
                    &[&r.room_id],
                )
                .await?
                .get(0);
            assert!((0..SNAPSHOT_INTERVAL).contains(&(r.event_seq - snapshot_seq)));
            if snapshot_seq < r.event_seq {
                replayed += 1;
            }
            let actual = recover(&pool)
                .await?
                .into_iter()
                .find(|x| x.room_id == r.room_id)
                .unwrap();
            assert_eq!(actual.event_seq, r.event_seq);
            assert_eq!(actual.status, r.status);
            assert_eq!(json!(actual.game), json!(r.game), "{kind} #{}", r.event_seq);
            assert_eq!(json!(actual.seats), json!(r.seats));
        }
        assert!(replayed > 0);
        if r.status == Status::Finished {
            conn.execute(
                "UPDATE t_room_state SET updated_at=CURRENT_TIMESTAMP - interval '2 hours' WHERE room_id=$1",
                &[&r.room_id],
            ).await?;
            assert!(recover(&pool).await?.iter().all(|x| x.room_id != r.room_id));
            let stored: i64 = conn
                .query_one(
                    "SELECT count(*) FROM t_room_state WHERE room_id=$1",
                    &[&r.room_id],
                )
                .await?
                .get(0);
            assert_eq!(stored, 1);
        }
        let totals = conn
            .query_one(
                "SELECT count(*),sum(delta) FROM t_room_score_history WHERE game_id=$1",
                &[&r.game.game_id],
            )
            .await?;
        assert_eq!(totals.get::<_, i64>(0), 4);
        assert_eq!(totals.get::<_, i64>(1), 0);
    }
    Ok(())
}
#[test]
fn missing_event_stops_recovery() {
    let mut r = Room::default();
    assert!(replay(&mut r, 2, "TRUSTEE", json!({"seat":1,"auto":true})).is_err());
    assert_eq!(r.event_seq, 0);
    assert_eq!(r.game.trustee[1], 0);
}

#[tokio::test]
#[ignore = "写入测试牌局，需要独立的 SANDAHA_TEST_DB_URL"]
async fn failed_settlement_leaves_no_partial_writes() -> Result<()> {
    let pool = connect(&env::var("SANDAHA_TEST_DB_URL")?).await?;
    let conn = pool.get().await?;
    let mut room = Room::new(&json!({})).unwrap();
    room.room_code = "789012".into();
    for uid in [1, 0, 0, 0] {
        room.join(uid, "对局测试").unwrap();
    }
    let mut deal = Changes::default();
    room.start(&mut deal);
    save(&pool, &mut room, &deal).await?;
    let mut result = Changes::default();
    let dealer = room.game.first_bid_seat;
    room.game.bid(dealer, 5).unwrap();
    room.game.surrender(dealer).unwrap();
    room.settle(&mut result);
    // 最后一条玩家记录违反数据库字段长度限制，整次结算都应回滚。
    let mut invalid = room.clone();
    invalid.seats[3].nickname = "牌".repeat(65);
    let error = save(&pool, &mut invalid, &result).await.unwrap_err();
    assert_eq!(
        error
            .downcast_ref::<tokio_postgres::Error>()
            .unwrap()
            .code(),
        Some(&tokio_postgres::error::SqlState::STRING_DATA_RIGHT_TRUNCATION)
    );
    let check = "SELECT event_seq, status,
        (SELECT count(*) FROM t_game_event WHERE room_id=$1),
        (SELECT count(*) FROM t_game_record WHERE room_id=$1),
        (SELECT count(*) FROM t_room_score_history WHERE room_id=$1)
        FROM t_room_state WHERE room_id=$1";
    let row = conn.query_one(check, &[&room.room_id]).await?;
    assert_eq!(row.get::<_, &str>(1), "PLAYING");
    assert_eq!([0, 2, 3, 4].map(|i| row.get::<_, i64>(i)), [1, 1, 0, 0]);
    save(&pool, &mut room, &result).await?;
    let row = conn.query_one(check, &[&room.room_id]).await?;
    assert_eq!(row.get::<_, &str>(1), "SETTLING");
    assert_eq!([0, 2, 3, 4].map(|i| row.get::<_, i64>(i)), [2, 2, 4, 1]);
    Ok(())
}
