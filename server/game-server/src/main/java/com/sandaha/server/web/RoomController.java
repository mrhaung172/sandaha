package com.sandaha.server.web;

import com.sandaha.server.room.RoomManager;
import com.sandaha.server.util.Maps;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/rooms")
public class RoomController {
    private final RoomManager rooms;

    public RoomController(RoomManager rooms) {
        this.rooms = rooms;
    }

    /** 等待开局的房间列表，支持按房间号 / 房主昵称搜索 */
    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) String keyword,
                                    @RequestParam(defaultValue = "sandaha") String gameType) {
        return Maps.map("ok", true, "rooms", rooms.listWaitingRooms(keyword, gameType), "ts", System.currentTimeMillis());
    }
}
