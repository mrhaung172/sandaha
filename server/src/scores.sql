WITH recent AS (
    SELECT *, (extract(epoch FROM created_at)*1000)::bigint AS played_at
    FROM t_room_score_history WHERE user_id=$1
    ORDER BY created_at DESC, id DESC LIMIT 600
), latest AS (
    SELECT DISTINCT ON (room_id) * FROM recent ORDER BY room_id, created_at DESC, id DESC
), records AS (
    SELECT room_id, count(*) AS rounds, jsonb_agg(jsonb_build_object(
        'gameId',game_id,'roundNo',round_no,'seat',seat,'delta',delta,'scoreAfter',score_after,
        'isDealer',is_dealer,'bidScore',bid_score,'xianScore',xian_score,'grade',grade,'playedAt',played_at
    ) ORDER BY created_at DESC,id DESC) AS games FROM recent GROUP BY room_id
), players AS (
    SELECT g.room_id, CASE WHEN g.user_id>0 THEN 'u'||g.user_id ELSE 's'||g.seat END AS key,
        g.user_id, (array_agg(g.seat ORDER BY g.id))[1] AS seat,
        (array_agg(coalesce(nullif(g.nickname,''),u.nickname) ORDER BY g.id DESC))[1] AS nick,
        sum(g.coin_delta) AS total, count(*) AS rounds
    FROM t_game_record g JOIN latest USING(room_id) LEFT JOIN t_user u ON u.id=g.user_id
    GROUP BY g.room_id, key, g.user_id
), totals AS (
    SELECT room_id, jsonb_agg(jsonb_build_object(
        'key',key,'userId',user_id,'seat',seat,'nickname',coalesce(nick,CASE WHEN user_id<=0 THEN 'AI'||(seat+1) ELSE '玩家' END),
        'isMe',user_id=$1,'isRobot',user_id<=0,'totalScore',total,'rounds',rounds
    ) ORDER BY (user_id=$1) DESC,total DESC,seat) AS people FROM players GROUP BY room_id
)
SELECT jsonb_build_object(
    'roomId',l.room_id,'roomCode',l.room_code,'baseStake',l.base_stake,'totalScore',l.score_after,
    'gameType',CASE WHEN starts_with(l.grade,'PAOHUZI_') THEN 'paohuzi' ELSE 'sandaha' END,
    'lastPlayedAt',l.played_at,'rounds',r.rounds,'records',r.games,'players',coalesce(t.people,'[]'::jsonb)
)
FROM latest l JOIN records r USING(room_id) LEFT JOIN totals t USING(room_id)
ORDER BY l.created_at DESC,l.id DESC
