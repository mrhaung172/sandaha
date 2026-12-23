use super::*;

fn unpack(frame: Message) -> Value {
    match frame {
        Message::Text(text) => serde_json::from_str(&text).unwrap(),
        Message::Binary(bytes) => {
            let (cmd, ts, id, data): (i32, i64, String, Value) =
                rmp_serde::from_slice(&bytes).unwrap();
            json!({"cmd":cmd,"ts":ts,"roomId":id,"data":wire::expand(data)})
        }
        _ => unreachable!(),
    }
}

#[test]
fn commands_are_bound_to_the_negotiated_format() {
    let data = json!({"gameId":"G123","step":0,"choice":2,"ready":false,"cardIds":[0,1,90,91]});
    let bytes = rmp_serde::to_vec(&(1110, 23, "R1", Short(&data))).unwrap();
    let binary = Message::Binary(bytes.clone().into());
    let text = Message::Text(
        json!({"cmd":1110,"seq":23,"roomId":"R1","data":data})
            .to_string()
            .into(),
    );
    let expected = (1110, 23, "R1".to_string(), data);
    assert_eq!(decode(binary.clone(), true).unwrap(), expected);
    assert_eq!(decode(text.clone(), false).unwrap(), expected);
    assert!(decode(binary, false).is_none());
    assert!(decode(text, true).is_none());
    let mut trailing = bytes;
    trailing.push(0);
    assert!(decode(Message::Binary(trailing.into()), true).is_none());
    assert!(decode(Message::Binary(vec![0x94, 1].into()), true).is_none());
}

#[test]
fn wire_sizes_and_round_trips() {
    // 以四家都已入桌的快照为起点。同一批逻辑消息分别编码，跑胡子两边都启用增量。
    for kind in ["sandaha", "paohuzi"] {
        let (mut count, mut text_bytes, mut binary_bytes) = (0, 0, 0);
        let mut sample = |cmd, id: &str, data: &Value, copies| {
            let Message::Text(text) = encode(cmd, id, data, false).1 else {
                unreachable!()
            };
            let Message::Binary(bytes) = encode(cmd, id, data, true).1 else {
                unreachable!()
            };
            text_bytes += copies * text.len();
            binary_bytes += copies * bytes.len();
            count += copies;
            let msg = unpack(Message::Binary(bytes));
            assert_eq!(msg["data"], *data);
            assert_eq!(msg["cmd"], cmd);
            assert_eq!(msg["roomId"], id);
        };
        for seed in 0..10 {
            let mut r = Room::new(&json!({"gameType":kind})).unwrap();
            for user in 1..=4 {
                r.join(user, "湖湘牌友").unwrap();
            }
            r.round_no = 1;
            r.status = Status::Playing;
            r.game = crate::game::Game::deal(0, 1, 10, seed, (kind == "paohuzi").then_some(true));
            r.game.trustee = [1; 4];
            r.refresh();
            for seat in 0..4 {
                sample(2040, &r.room_id, &r.snapshot(seat), 1);
            }
            while r.status == Status::Playing {
                let old = r.clone();
                r.auto_at = 1;
                let mut out = Changes::default();
                r.tick(&mut out).unwrap();
                for (uid, cmd, data) in out.messages {
                    sample(cmd, &r.room_id, &data, if uid == 0 { 4 } else { 1 });
                }
                if out.phz_update {
                    for seat in 0..4 {
                        sample(2041, &r.room_id, &r.phz_delta(&old, seat), 1);
                    }
                }
            }
        }
        println!("{kind} frames={count} json={text_bytes} msgpack={binary_bytes}");
        assert!(binary_bytes < text_bytes);
    }
}

#[test]
fn broadcast_shares_bytes_and_private_frames_stay_with_the_seat() {
    let mut hub = Hub::default();
    let mut r = Room::new(&json!({})).unwrap();
    let mut sockets = vec![];
    for uid in 1..=4 {
        r.join(uid, "玩家").unwrap();
        let (tx, rx) = Sender::channel(uid <= 2);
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
            let (_, message) = rx.try_recv().unwrap();
            assert_eq!(unpack(message.clone())["data"]["seat"], 1);
            if i < 2 {
                let Message::Binary(bytes) = message else {
                    panic!("expected binary")
                };
                let reference = shared.get_or_insert_with(|| bytes.clone());
                assert_eq!(bytes.as_ptr(), reference.as_ptr());
            } else {
                assert!(matches!(message, Message::Text(_)));
            }
        }
        if i == 1 {
            let (cmd, frame) = rx.try_recv().unwrap();
            let view = unpack(frame);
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
        let (tx, rx) = Sender::channel(uid <= 2);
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
                while let Ok((cmd, message)) = rx.try_recv() {
                    if !matches!(cmd, 2040 | 2041) {
                        continue;
                    }
                    found = true;
                    assert_eq!(matches!(message, Message::Binary(_)), seat < 2);
                    let mut frame = unpack(message);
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
