package com.sandaha.server;

import com.sandaha.server.persist.*;
import com.sandaha.server.room.RecoveryService;
import com.sandaha.server.service.AuthService;
import com.sandaha.server.service.UserService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"spring.datasource.url=${SANDAHA_TEST_DB_URL}", "app.sandaha.gate.enabled=false"})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "SANDAHA_TEST_DB_URL", matches = "jdbc:postgresql://[^/]+/sandaha_check(\\?.*)?")
class PostgresPersistenceTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired PersistQueue queue;
    @Autowired UserService users;
    @Autowired AuthService auth;
    @Autowired MockMvc mvc;

    @Test
    void replayDoesNotDuplicateEventsOrScores() throws Exception {
        String id = UUID.randomUUID().toString();
        var user = users.loginByUsername("小明A" + id);
        assertThat(users.loginByUsername("小明a" + id).id()).isEqualTo(user.id());

        EventData event = new EventData(id, 1, id, "DEAL", "{\"牌\":\"♠\"}", true);
        SnapshotData snap = new SnapshotData();
        snap.roomId = snap.gameId = id;
        snap.roomCode = "001234";
        snap.status = "PLAYING";
        snap.eventSeq = 1;
        snap.stateJson = "{}";
        queue.addCritical(event, snap).future.get(5, TimeUnit.SECONDS);

        snap.status = "SETTLING";
        snap.eventSeq = 2;
        snap.stateJson = "{\"done\":true}";
        SettleData settle = new SettleData();
        settle.roomId = settle.gameId = id;
        settle.roomCode = snap.roomCode;
        snap.roundNo = settle.roundNo = 1;
        settle.totalRounds = 8;
        settle.ownerUserId = user.id();
        RecordData record = new RecordData();
        record.userId = user.id();
        record.isDealer = true;
        record.grade = "WIN";
        record.coinDelta = record.scoreAfter = 30;
        settle.records.add(record);
        for (int i = 0; i < 2; i++) {
            queue.addSettle(event, snap, settle).future.get(5, TimeUnit.SECONDS);
        }

        byte[] payload = jdbc.queryForObject("SELECT payload FROM t_game_event WHERE game_id=? AND auto", byte[].class, id);
        assertThat(payload).isEqualTo(event.payloadJson.getBytes(StandardCharsets.UTF_8));
        byte[] blob = jdbc.queryForObject("SELECT state_blob FROM t_room_state WHERE room_id=? AND event_seq=2", byte[].class, id);
        assertThat(RecoveryService.gunzip(blob)).isEqualTo(snap.stateJson);
        assertThat(jdbc.queryForObject("SELECT status FROM t_room WHERE room_id=? AND finished_at IS NULL", String.class, id))
                .isEqualTo("PLAYING");
        mvc.perform(get("/api/v1/rule-profiles"))
                .andExpect(jsonPath("$[?(@.profileId == 'hunan_standard')].jsonBody").isNotEmpty());
        mvc.perform(get("/api/v1/users/me/room-scores").cookie(new Cookie(AuthService.COOKIE_NAME, auth.issueToken(user.id()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rooms[0].rounds").value(1))
                .andExpect(jsonPath("$.rooms[0].players[0].totalScore").value(30))
                .andExpect(jsonPath("$.rooms[0].records[0].isDealer").value(true))
                .andExpect(jsonPath("$.rooms[0].records[0].playedAt").isNumber());

        snap.status = "FINISHED";
        snap.roundNo = settle.roundNo = settle.totalRounds;
        snap.gameId = settle.gameId = UUID.randomUUID().toString();
        record.scoreAfter += record.coinDelta;
        queue.addSettle(null, snap, settle).future.get(5, TimeUnit.SECONDS);
        assertThat(jdbc.queryForObject("SELECT status FROM t_room WHERE room_id=? AND finished_at IS NOT NULL", String.class, id))
                .isEqualTo("FINISHED");
        assertThat(jdbc.queryForObject("SELECT SUM(delta) FROM t_room_score_history WHERE room_id=?", Integer.class, id))
                .isEqualTo(60);
    }
}
