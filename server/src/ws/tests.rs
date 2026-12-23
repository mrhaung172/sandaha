use super::*;

#[test]
fn broadcast_shares_bytes_and_private_frames_stay_with_the_seat() {
    let mut hub = Hub::default();
    let mut r = Room::new(&json!({})).unwrap();
    let mut sockets = vec![];
    for uid in 1..=4 {
        r.join(uid, "玩家").unwrap();
        let (tx, rx) = mpsc::channel(8);
        hub.sessions.get_mut().unwrap().insert(
            uid,
            Session {
                room: if uid == 4 {
                    "other".into()
                } else {
                    r.room_id.clone()
                },
                tx,
                phz_delta: false,
            },
        );
        sockets.push(rx);
    }
    hub.rooms.get_mut().unwrap().insert(r.clone());
    let mut out = Changes::default();
    out.messages.push((0, 2012, json!({"seat":1})));
    out.messages.push((2, 2011, json!({"seat":1,"hand":[4,8]})));
    hub.publish(&r, &r, out);
    let mut shared = None;
    for (i, rx) in sockets.iter_mut().enumerate() {
        if i != 3 {
            let (_, text) = rx.try_recv().unwrap();
            let reference = shared.get_or_insert_with(|| text.clone());
            assert_eq!(text.as_ptr(), reference.as_ptr());
        }
        if i == 1 {
            let (cmd, text) = rx.try_recv().unwrap();
            let view: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(cmd, 2011);
            assert_eq!(view["roomId"], r.room_id);
            assert_eq!(view["data"]["hand"], json!([4, 8]));
        }
        assert!(rx.try_recv().is_err());
    }
}

#[test]
fn delta_rebuilds_every_private_view_and_legacy_clients_keep_snapshots() {
    let mut hub = Hub::default();
    let mut r = Room::new(&json!({"gameType":"paohuzi"})).unwrap();
    let mut sockets = vec![];
    for uid in 1..=4 {
        r.join(uid, "测试").unwrap();
        let (tx, rx) = mpsc::channel(16);
        hub.sessions.get_mut().unwrap().insert(
            uid,
            Session {
                room: r.room_id.clone(),
                tx,
                phz_delta: uid != 4,
            },
        );
        sockets.push(rx);
    }
    r.start(&mut Changes::default());
    hub.rooms.get_mut().unwrap().insert(r.clone());
    for seed in 0..10 {
        r.game = crate::game::Game::deal(0, 1, 10, seed, Some(true));
        r.game.trustee = [1; 4];
        r.status = Status::Playing;
        while r.status == Status::Playing {
            let old = r.clone();
            r.auto_at = 1;
            let mut out = Changes::default();
            r.tick(&mut out).unwrap();
            hub.publish(&old, &r, out);
            for (seat, rx) in sockets.iter_mut().enumerate() {
                let mut found = false;
                while let Ok((cmd, text)) = rx.try_recv() {
                    if !matches!(cmd, 2040 | 2041) {
                        continue;
                    }
                    found = true;
                    let mut frame: Value = serde_json::from_str(&text).unwrap();
                    let mut data = frame["data"].take();
                    if seat == 3 || r.status != Status::Playing {
                        assert_eq!(cmd, 2040);
                        assert_eq!(data, r.snapshot(seat));
                    } else {
                        assert_eq!(cmd, 2041);
                        let mut view = old.snapshot(seat);
                        let patch = data.as_object_mut().unwrap().remove("paohuzi").unwrap();
                        view["paohuzi"]
                            .as_object_mut()
                            .unwrap()
                            .extend(patch.as_object().unwrap().clone());
                        view.as_object_mut()
                            .unwrap()
                            .extend(data.as_object().unwrap().clone());
                        assert_eq!(view, r.snapshot(seat));
                    }
                }
                assert!(found);
            }
        }
    }
}
