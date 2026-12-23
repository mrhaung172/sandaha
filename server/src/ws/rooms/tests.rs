use super::*;
use serde_json::json;

fn waiting(code: &str, created: i64) -> Room {
    let mut r = Room::new(&json!({})).unwrap();
    r.room_code = code.into();
    r.created_at = created;
    r.join(1, "Alice").unwrap();
    r
}

#[test]
fn lobby_and_code_index_follow_seat_and_status_changes() {
    let mut rooms = Rooms::default();
    let mut room = waiting("112233", 1);
    let table = rooms.insert(room.clone());
    assert!(Arc::ptr_eq(&rooms.find("112233").unwrap(), &table));
    assert!(Arc::ptr_eq(&rooms.find(&room.room_id).unwrap(), &table));
    assert_eq!(rooms.list("sandaha", "alice").len(), 1);
    assert!(rooms.list("paohuzi", "").is_empty());
    room.seats[0].online = false;
    rooms.update(&room, Listing::from_room(&room));
    assert_eq!(rooms.waiting(), 1);
    assert!(rooms.list("sandaha", "").is_empty());
    room.seats[0].online = true;
    rooms.update(&room, Listing::from_room(&room));
    assert_eq!(rooms.list("sandaha", "1122").len(), 1);
    room.status = Status::Playing;
    rooms.update(&room, Listing::from_room(&room));
    assert_eq!(rooms.waiting(), 0);
    assert!(rooms.list("sandaha", "").is_empty());
    rooms.remove(&room.room_id);
    assert!(rooms.find("112233").is_none());
    assert!(rooms.find(&room.room_id).is_none());
}

#[test]
fn lobby_filters_before_taking_the_latest_sixty() {
    let mut rooms = Rooms::default();
    for i in 100000..100070 {
        rooms.insert(waiting(&i.to_string(), i));
    }
    let list = rooms.list("sandaha", "");
    assert_eq!(list.len(), 60);
    assert_eq!(list[0]["roomCode"], "100069");
    assert_eq!(list[59]["roomCode"], "100010");
    assert_eq!(rooms.list("sandaha", "100001")[0]["roomCode"], "100001");
}

#[test]
fn rescheduling_and_removal_cancel_old_deadlines() {
    let mut rooms = Rooms::default();
    let a = waiting("100001", 1);
    let b = waiting("100002", 2);
    let first = rooms.insert(a.clone());
    let second = rooms.insert(b.clone());
    rooms.schedule(&a.room_id, 30);
    rooms.schedule(&b.room_id, 20);
    rooms.schedule(&a.room_id, 10);
    assert_eq!(rooms.deadlines.len(), 2);
    assert!(matches!(rooms.next(9),Wake::Wait(d) if d==Duration::from_millis(1)));
    assert!(matches!(rooms.next(10),Wake::Due(t) if Arc::ptr_eq(&t,&first)));
    rooms.schedule(&b.room_id, i64::MAX);
    assert!(matches!(rooms.next(20), Wake::Idle));
    rooms.schedule(&a.room_id, 40);
    rooms.schedule(&b.room_id, 40);
    rooms.remove(&a.room_id);
    assert!(matches!(rooms.next(40),Wake::Due(t) if Arc::ptr_eq(&t,&second)));
    assert!(matches!(rooms.next(50), Wake::Idle));
}
