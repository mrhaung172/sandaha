INSERT INTO t_game_event(game_id,event_seq,room_id,event_type,payload,auto)
SELECT $1, $3::bigint - cardinality($4::text[]) + n, $2, kind, payload, automatic
FROM unnest($4::text[], $5::bytea[], $6::boolean[]) WITH ORDINALITY
    AS ev(kind, payload, automatic, n)
ON CONFLICT(game_id,event_seq) DO NOTHING
