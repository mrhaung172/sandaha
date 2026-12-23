-- 和事件、快照一起提交。结算参数从 $11 开始。
, room_info AS (
    INSERT INTO t_room(room_id,room_code,rule_profile_id,rule_profile_version,base_stake,owner_id,status,finished_at)
    VALUES($2,$7,$11,1,$12,$13,CASE WHEN $9='FINISHED' THEN 'FINISHED' ELSE 'PLAYING' END,
           CASE WHEN $9='FINISHED' THEN CURRENT_TIMESTAMP END)
    ON CONFLICT(room_id) DO UPDATE SET status=excluded.status,finished_at=excluded.finished_at
), players AS (
    SELECT (n-1)::smallint AS seat, uid, nickname, delta, score,
           n-1 = $14::integer AS dealer
    FROM unnest($23::bigint[], $24::text[], $25::integer[], $26::integer[])
         WITH ORDINALITY AS p(uid, nickname, delta, score, n)
), records AS (
    INSERT INTO t_game_record (
        game_id, room_id, round_no, seat, user_id, nickname, is_dealer, is_surrender,
        bid_score, trump, xian_score, undercut_mult, bottom_points, grade, coin_delta, duration_ms
    )
    SELECT $1, $2, $8, seat, uid, nickname, dealer, $15, $16, $17, $18, $19, $20, $21, delta, $22
    FROM players
    ON CONFLICT (game_id, seat) DO NOTHING
)
INSERT INTO t_room_score_history (
    user_id, room_id, room_code, game_id, round_no, seat, delta, score_after,
    base_stake, is_dealer, bid_score, xian_score, grade
)
SELECT uid, $2, $7, $1, $8, seat, delta, score, $12, dealer, $16, $18, $21
FROM players WHERE uid > 0
ON CONFLICT (game_id, user_id) DO NOTHING
