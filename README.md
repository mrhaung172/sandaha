# 湖湘牌局 · 三打哈与跑胡子

支持四人三打哈和四人跑胡子，共用大厅、房间、托管、断线恢复和本房积分。后端使用 Java 21、Spring Boot 3 和 PostgreSQL，前端使用 Vite、Vue 3 和 DOM/CSS。三打哈的开发方案见 [技术方案](./三打哈棋牌游戏技术方案.md)。

## 四人跑胡子

四家都拿牌。大小一至十各 4 张，庄家 15 张，其他三家各 14 张，余下 23 张放进牌墩。大小二、七、十为红字。首局随机坐庄，胡牌者下局坐庄，荒庄则轮到庄家下家。

起手自动理牌一次，提、坎、顺子、二七十、大小绞、对子和搭子按列摆放。轻点选牌，点“出牌”确认。拖到另一列合并，拖到列间或两侧空白处单独成列。每列最多四张，拖进满列会和落点处的牌交换。键盘可用 Shift 加方向键移动牌。

等其他人操作时也能理牌。手动分组只改变显示，不能拆开规则锁定的坎出牌。同一浏览器标签页内刷新或暂离回来会保留本局分组。

吃牌需要比牌时必须同时比出，坎不能拆。偎、提优先，随后依次处理胡、跑碰、吃。同一张牌有多家可胡时按行牌顺序取首家，翻牌者优先。手打的牌和牌墩翻出的牌都能胡。

同一张牌既能吃又能碰时，同时显示“吃、碰、过”。点“过”一次放弃这张牌的吃和碰。只有一种吃法时点“吃”直接执行，多种吃法时选择具体组合，关闭选择框仍可改选。若翻牌者也能吃，下家选碰可直接碰，选吃则等翻牌者放弃后自动执行。

| 门子 | 小字胡息 | 大字胡息 |
| --- | ---: | ---: |
| 碰 | 1 | 3 |
| 坎、偎、一二三、二七十 | 3 | 6 |
| 跑 | 6 | 9 |
| 提 | 9 | 12 |

普通顺子、绞牌和将不计胡息。有跑或提时须留一对将，共凑满五门。6 胡起，6～8 胡算 1 份，9～11 胡算 2 份，此后每满 3 胡增加 1 份。

带红黑默认开启，按整副胡牌含已亮门子的红字数计倍。

| 红字数 | 名堂 | 倍数 |
| --- | --- | ---: |
| 0 | 黑胡 | 5 |
| 1 | 一点红 | 3 |
| 2～7 | 平胡 | 1 |
| 8～9 | 小红 | 2 |
| 10 及以上 | 大红 | 4 |

每家应付积分等于底注 × 份数 × 红黑倍数 × 自摸倍数。关闭红黑后，所有颜色倍数均为 1。自摸独立翻 2 倍。牌墩翻出时另外三家各付一份，手打点炮由点炮者包三家。荒庄无人加减分。

## 目录结构

```
sandaha/
├─ 三打哈棋牌游戏技术方案.md     # 设计文档（v3.7）
├─ deploy/                        # 发布、回滚、迁移脚本和服务器配置
├─ server/                        # Maven 多模块（JDK 21）
│  ├─ game-common/                # 纯 Java 规则内核：牌/牌型/跟牌生成/甩牌/抠底/结算/状态机 + 单元测试
│  └─ game-server/                # Spring Boot + WebSocket：房间 Actor、L1 AI、异步落库、恢复、协议
│     ├─ src/main/resources/application.yml   # 端口 8090、PostgreSQL、持久化与恢复配置
│     └─ src/main/resources/schema.sql        # PostgreSQL 建表和索引
└─ web-client/                    # Vite + Vue 3 + TS + Pinia（纯 2D DOM/CSS 牌桌，无 Three.js 依赖）
   ├─ src/
   │  ├─ games/registry.ts           # 玩法注册表（三打哈 / 跑胡子 / 斗地主 / 麻将：名称、人数、上线状态）
   │  ├─ games/sandaha/              # 三打哈牌桌模块：HUD、出牌区、叫分/定主/扣底/出牌操作、记牌器、结算详情
   │  ├─ games/paohuzi/             # 四人跑胡子字牌、吃比选项、牌河及结算
   │  ├─ components/table/           # 所有玩法共用的牌桌外壳：TableShell（顶栏/排座/菜单/积分榜/断线）、
   │  │                              #   SeatBadge、ActionBar（统一操作条+倒计时）、PokerHand（滑动多选手牌）、ResultModal
   │  ├─ components/PlayingCard.vue  # 2D 平面纸牌（中央大号点数 + 花色 / 皇冠王 / 牌背）
   │  ├─ views/LoginView.vue         # 玩家登录（输入用户名即可，Cookie 保持 1 年）
   │  ├─ views/LobbyView.vue         # 大厅（玩法切换、快速开始/创建/人机/房间号加入、公开房间、战绩）
   │  ├─ views/RoomView.vue          # 多人房间等待页（按玩法人数排座、准备、踢人、解散、开局）
   │  ├─ views/TableView.vue         # 按 room.gameType 分发到对应玩法的牌桌模块
   │  ├─ styles/                     # tokens（设计令牌）/ base / cards / pages / table（外壳）
   │  ├─ dev/mock.ts                 # 开发期 UI 预览：`npm run dev` 后访问 /?mock=playing 等（仅 DEV 生效）
   │  ├─ game/settings.ts            # 玩家偏好（音效开关，本地持久化）+ 全局共享倒计时时钟
   │  ├─ game/audio.ts               # WebAudio 拟人出牌/牌桌音效 + 人声播报播放
   │  ├─ game/voice.ts               # 报牌/叫分语音 key 映射（牌面/对子/牌型/分数）
   │  ├─ stores/game.ts              # Pinia：登录、房间、对局状态、WS 消息归约
   │  └─ data/cards.ts               # 92 张牌元数据与客户端理牌
   ├─ public/audio/voice/            # 人声报牌/叫分语音资源（由 scripts/gen-voice.py 生成）
   └─ scripts/gen-voice.py           # 语音资源批量生成脚本（edge-tts + ffmpeg）
```

## 环境要求

- JDK 21、Maven 3.9+
- Node.js 20+（推荐 22）
- PostgreSQL 16，UTF-8，支持 ICU 排序规则。应用首次启动时执行 [schema.sql](server/game-server/src/main/resources/schema.sql)，创建 14 张表、索引和用户名排序规则。
- 默认连接 `jdbc:postgresql://127.0.0.1:5432/sandaha_game?reWriteBatchedInserts=true`，默认用户 `sandaha`。通过 `DB_URL`、`DB_USER` 和 `DB_PASSWORD` 配置连接。不要将生产密码写入仓库。

## 部署

[部署和回滚手册](deploy/README.md) 包含全量发布、单独更新前后端、数据库备份、首次安装和旧库迁移。当前使用 Nginx、systemd 与本机 PostgreSQL。

## 启动

### 1. 后端（端口 8090）

在本机 PostgreSQL 使用管理员账号初始化一次，交互设置角色密码。

```bash
createuser -U postgres -P sandaha
createdb -U postgres -O sandaha -E UTF8 -T template0 sandaha_game
```

PowerShell 中在启动后端的终端设置密码。

```powershell
$env:DB_PASSWORD = (Get-Credential -UserName sandaha -Message 'PostgreSQL').GetNetworkCredential().Password
```

> 本机 8080 被其他服务占用，后端使用 8090；`web-client/vite.config.ts` 已代理到 8090。

```bash
cd server
mvn -pl game-server -am -DskipTests package
java -jar game-server/target/game-server-0.1.0.jar
# 未验证访问密码时查看 /api/v1/gate/status，通过门禁后可请求 /api/v1/health
```

### 2. 前端（Vite 开发服务器）

```bash
cd web-client
npm ci
npm run dev
# 打开终端打印的地址（默认 http://127.0.0.1:5173；端口被占用时自动换端口）
# 已开启局域网访问（host 0.0.0.0）：手机与电脑同一 Wi-Fi 时打开终端打印的 Network 地址即可使用移动端布局
```

生产构建：`npm run build`（产物在 `web-client/dist`，可通过 Nginx 将 `/api`、`/ws` 反代到后端 8090）。

## 测试

```bash
cd server
mvn -pl game-common -am test
```

覆盖：发牌/牌型（含 6677 非法、无主 7777 非拖拉机）、跟牌结构降级、毙/垫/甩牌最大性与降级、叫分与 7 常主强制叫分、抠底倍数（甩牌固定 ×1）、结算六档边界、零和校验、投降，以及 40 局 4 机器人随机自对弈整局校验。

PostgreSQL 集成测试会写入测试数据，使用独立的 `sandaha_check` 数据库。以该库所有者的 `DB_USER` 和 `DB_PASSWORD` 运行以下命令。未提供测试地址时，仅跳过这项集成测试。

```powershell
# 在仓库根目录执行
$env:SANDAHA_TEST_DB_URL = 'jdbc:postgresql://127.0.0.1:5432/sandaha_check?reWriteBatchedInserts=true'
mvn -f server/pom.xml clean verify
Remove-Item Env:SANDAHA_TEST_DB_URL
```

## 已实现功能

- **完整湖南标准规则**：两副去 3/4 共 92 张、80 起叫**循环来回叫**（不叫退出、未不叫可继续叫、最低 5 分、最后未不叫者做庄）、7 常主强制 ≤70、定主（含无主）、扣底、投降、单/对/拖拉机/甩牌、跟牌结构强制、毙/盖毙/垫牌、抠底（单 ×1 / 对 ×2 / k 连对 ×2k / 甩牌固定 ×1）、六档零和结算、**大光锁定快速完结**（闲家牌分−庄分≥70 或庄家余牌无分牌时提前结算，余牌不再进行）。
- **服务端**：WebSocket JSON 协议（文档第 5.8 节命令与错误码）、房间 Actor 串行执行、单实例内存缓存（Caffeine 有界）、L1 启发式 AI（叫分/定主/扣底/出牌/协作）、单回合超时 AI 代打（仅在线玩家；离线/暂离回合等待本人回来）+ **2 分钟无主动操作/离线才托管**、断线重连/重启恢复后重置完整回合计时、暂离保留对局（大厅“继续对局”）与强制新开确认、再来一局。
- **多人房间与房间管理**：大厅支持创建房间（底注、空位可由 AI 补齐）、输入房间号加入、公开房间列表与搜索（`GET /api/v1/rooms?keyword=` 按房间号/房主搜索，REST 列表 6s 自动刷新）、快速加入；房间等待页展示 4 个座位、房主/我/AI/在线/准备状态与本房积分；房主可移出玩家、解散房间、开局（空位 AI 补齐或满 4 人全部准备），玩家可准备/取消准备、离开房间，支持多真人同房对局与跨局连打。
- **房间维度积分**：每个座位进入房间初始 0 分，每局结算按零和累加到各座位本房积分（可为负，如庄家 -60 / 闲家 +20）；不再绑定或修改个人 `t_user.coin`，结算写 `t_game_record` 对局记录并同步写入 `t_room_score_history` 房间积分历史；积分随 `t_room_state` 快照持久化，重启恢复/再来一局均保留。
- **玩家登录与战绩查询**：进入游戏前需输入用户名登录（无需密码，用户名暂不做格式限制；不存在则自动建号）；登录状态由服务端下发 HttpOnly Cookie `sd_token`，有效期 1 年，WebSocket 握手与 REST 接口均支持 Cookie 鉴权；大厅展示当前玩家，提供“我的战绩”弹窗按房间汇总/展开每局分数变化（`GET /api/v1/users/me/room-scores`，可按房间号筛选）及“退出登录”。
- **全站访问密码门禁**：首次访问必须先输入访问密码（默认 `9527666`，可通过配置 `app.sandaha.gate.password` / 环境变量 `GATE_PASSWORD` 修改），并点击“确认真人”（一次性挑战 + 按压时长校验 + 按 IP 失败限速，防机器人扫描/爆破）；通过后下发 HttpOnly Cookie `sd_gate` 保持 1 年。未通过前，除 `/api/v1/gate/*` 外所有 REST 接口与 `/ws` WebSocket 握手均返回 403，前端也只展示访问验证页；已通过浏览器再次打开自动跳过验证。
- **异步落 PostgreSQL**：有界 `PersistQueue` + 单写线程按 50ms / 100 条批量写 `t_game_event` 与 `t_room_state`（gzip 快照），关键节点等待刷盘；结算幂等写 `t_game_record`（房间积分保存在快照座位中）。
- **重启恢复**：启动时从 `t_room_state` 恢复 PLAYING/FINISHED 房间并继续倒计时；恢复完成前拒绝登录；客户端重连自动携带 `resumeRoomId` 并拉取快照。
- **手机牌桌横屏**。登录、大厅和等待房间跟随设备方向。手机进入三打哈或跑胡子牌桌后尝试锁定横屏，浏览器不支持或拒绝锁定时，页面自行旋转牌桌和结算弹窗。退出或暂离牌桌后解除方向锁定。桌面窗口仍按原来的宽高布局。
- **2D 精美前端**：纯 DOM/CSS 平面牌桌（丝绒桌面 + 木框金边 + 中心徽记水印）；自己手牌一字直线、20% 重叠紧凑排列（牌面随窗口尺寸缩放）、每张牌只显示中央大号点数+花色（等高大数字字体，A/K/Q/J/10 等全部等高统一）、大小王用皇冠图案（大王红/小王黑）；牌局比分在**顶部栏**（庄分 / 闲家得分 / 庄家）；出牌操作条位于手牌上方（叫分/定主面板同位置并显示剩余秒数），出牌区大牌面平铺且带赢家金框，**仅闲家赢得本轮且得分 > 0 时显示“赢 +N 分”/中心提示**；**白金岛风格记牌器**（四门 A K Q J 10 9 8 6 5 剩余张数网格 + 常主王/7/2 剩余数，0 张置灰，右侧历史出牌记录）；跟牌时不可出的牌自动置灰（深灰斜纹）不可选（服务端私有下发 `LEGAL_HINT` 可选牌提示）、出牌操作条为“清空 / 出牌 / 提示”三个按钮（点击“提示”按规则自动选中可出的牌）；抠底平面翻开、结算弹窗（含“提前结束”标识与本房积分）；顶部栏/座位/房间页均显示本房积分；托管、WebAudio 拟人出牌音效（单张/对子/拖拉机/甩牌/毙/垫牌分层合成，分牌清脆提示与王/常主厚重落牌，四家座位不同手劲音色与左右方位混响，毙/甩/王带呼喝声）、人声报牌与叫分播报（单张念“黑桃A/红桃2/大王”，J 读作“钩”、Q 读作“圈”、A 读作“尖”、2 直接读“二”；对子念“一对7”，多张念“拖拉机/甩牌/毙了/垫牌/组合牌”，叫分念“80分…5分”或“不叫”；首出（首家）打主牌时在牌面/牌型后停顿一下再喊“吊主”，如“红桃二…吊主”“一对二…吊主”“拖拉机…吊主”；播报按队列顺序进行、不打断当前句子，待播只留最新一条避免滞后）、刷新重连恢复。

## 后续可迭代

- 观战与回放播放器（MinIO 归档）、房间聊天/表情
- 客户端合法牌型预置灰、提示功能已在出牌操作条实现（提示可进一步支持多解轮换）
- 移动端画质分级与性能优化
- JWT 刷新、管理后台、限流风控与压测
