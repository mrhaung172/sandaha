INSERT INTO t_room_state(room_id,room_code,game_id,round_no,status,event_seq,state_blob)
VALUES($2,$7,$1,$8,$9,$3,$10)
ON CONFLICT(room_id) DO UPDATE SET room_code=excluded.room_code,game_id=excluded.game_id,
    round_no=excluded.round_no,status=excluded.status,event_seq=excluded.event_seq,
    state_blob=excluded.state_blob,updated_at=CURRENT_TIMESTAMP
