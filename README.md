# 湖湘牌局 · 三打哈与跑胡子

支持四人三打哈和四人跑胡子，共用大厅、房间、托管、断线恢复和本房积分。后端使用 Rust、Axum、Tokio 和 PostgreSQL，前端使用 React、PixiJS 8、TypeScript 和 Vite。三打哈的早期规则设计见 [历史技术方案](./三打哈棋牌游戏技术方案.md)。

## 四人跑胡子

四家都拿牌。大小一至十各 4 张，庄家 15 张，其他三家各 14 张，余下 23 张放进牌墩。大小二、七、十为红字。首局随机坐庄，胡牌者下局坐庄，荒庄则轮到庄家下家。

起手自动理牌一次，提、坎、顺子、二七十、大小绞、对子和搭子按列摆放。轻点选牌，点“出牌”确认。拖到另一列合并，拖到列间或两侧空白处单独成列。每列最多四张，拖进满列会和落点处的牌交换。键盘可用 Shift 加方向键移动牌。

等其他人操作时也能理牌。手动分组只改变显示，不能拆开规则锁定的坎出牌。同一浏览器标签页内刷新或暂离回来会保留本局分组。

牌墩由服务端自动翻牌。自己的头像和积分在手牌左下角，下家在右侧，对家在上方，上家在左侧。座位旁的“摸”和“出”标明牌的来源。无人接的牌按顺序落入来源玩家与下家之间的角落。

吃牌需要比牌时必须同时比出，坎不能拆。偎、提优先，随后依次处理胡、跑碰、吃。同一张牌有多家可胡时按行牌顺序取首家，翻牌者优先。手打的牌和牌墩翻出的牌都能胡。

手里有对子，自己摸到第三张就自动偎，之前过碰也一样。偎落牌后，四家都只看见最上面一张，下面两张盖住，胡息和红字数按三张实牌计算。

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
├─ protocol/keys.json             # Rust 与 TypeScript 共用的网络短键表
├─ server/                        # Rust 服务 sandaha-server
│  ├─ Cargo.toml / Cargo.lock      # 构建和依赖版本
│  ├─ schema.sql                   # PostgreSQL 建表和索引，编译时嵌入服务
│  ├─ src/
│  │  ├─ main.rs / http.rs / ws.rs # 启动、门禁、登录、连接和消息投递
│  │  ├─ wire.rs                   # 网络字段编码和还原
│  │  ├─ ws/rooms.rs / ws/metrics.rs # 房号索引、定时调度与运行指标
│  │  ├─ room.rs                   # 房间生命周期、托管、计时和私有视图
│  │  ├─ game.rs / cards.rs        # 牌局、三打哈规则和 AI
│  │  ├─ paohuzi.rs                # 跑胡子规则和 AI
│  │  └─ db.rs / settle.sql / scores.sql # 事件、快照、恢复、结算和战绩查询
│  └─ tests/                       # HTTP、WebSocket 和重启集成测试
└─ web-client/                    # React 19 + PixiJS 8 + TypeScript
   ├─ src/
   │  ├─ main.tsx / App.tsx          # H5 入口、微信引导、访问验证与页面切换
   │  ├─ api/wire.ts / ws.ts         # HTTP 短键、MessagePack、重连与心跳
   │  ├─ views/                      # React 登录、大厅、战绩、房间
   │  ├─ components/Controls.tsx      # 通用对话框、外观、全屏及静态牌面预览
   │  ├─ table/Table.tsx             # 牌桌入口，管理生命周期与菜单
   │  ├─ table/Board.tsx             # PixiJS 画布、指针事件及键盘访问
   │  ├─ table/scene.ts / art.ts     # 场景、精灵与纹理缓存
   │  ├─ table/Session.ts / layout.ts # 选牌、拖放、视口布局和命中检测
   │  ├─ table/Actions.tsx / Result.tsx / Tracker.tsx  # 操作、结算、记牌器
   │  ├─ games/registry.ts           # 玩法注册表
   │  ├─ games/sandaha/              # 三打哈场景与跟牌规则
   │  ├─ games/paohuzi/              # 四人字牌场景及理牌算法
   │  ├─ styles/                     # tokens（设计令牌）/ base / cards / pages / table（外壳）
   │  ├─ dev/mock.ts                 # 开发期 UI 预览：`npm run dev` 后访问 /?mock=playing 等（仅 DEV 生效）
   │  ├─ game/settings.ts            # 玩家偏好（音效、外观、本地持久化）
   │  ├─ game/audio.ts               # WebAudio 拟人出牌/牌桌音效 + 人声播报播放
   │  ├─ game/voice.ts               # 报牌/叫分语音 key 映射（牌面/对子/牌型/分数）
   │  ├─ stores/game.ts              # MobX 共享登录、房间、对局状态和 WS 消息处理
   │  └─ data/cards.ts               # 92 张牌元数据与客户端理牌
   ├─ public/audio/voice/            # 三打哈与跑胡子的语音资源，可通过 scripts/gen-voice.py 重新生成
   └─ scripts/gen-voice.py           # 语音资源批量生成脚本（edge-tts + ffmpeg）
```

## H5 客户端

```mermaid
flowchart TD
  H[H5 游戏客户端] --> R[React 大厅与房间]
  H --> T[PixiJS 游戏桌面]
  R <--> S[MobX 会话与牌局状态]
  T <--> S
  S <--> A[HTTP 与 WebSocket]
```

大厅和牌桌使用同一条 WebSocket 连接。进桌时创建 Pixi 应用，离桌时释放纹理、画布、计时器和订阅。切换横竖屏只更新尺寸，不重建牌局。新增玩法需要在 `games/registry.ts` 注册，在 `games/<id>/` 实现规则和场景，接入 `table/scene.ts`、`Session.ts`、`Actions.tsx` 及结算展示。

本地启动后可访问 `/?mock=lobby`、`/?mock=room`、`/?mock=bury`、`/?mock=follow`、`/?mock=slough`、`/?mock=paohuzi-mid`、`/?mock=paohuzi-alert`、`/?mock=result` 查看各个界面。生产构建关闭预览入口。

### 网络协议

网页首次请求 `/api/v1/gate/status?k=1` 时协商格式。服务端返回短键后，网页在 HTTP 请求和响应中使用短键，房间搜索的查询参数也按同一张表转换。未指定 `k=1` 时接口仍使用原字段名，旧版服务返回原字段时网页沿用旧协议。

新客户端通过 `/ws` 协商子协议 `hxp.msgpack.v1`。每条 WebSocket 二进制消息包含一个 MessagePack 数组，表中的 `data` 递归使用短键。

| 方向 | 数组顺序 |
| --- | --- |
| 客户端到服务端 | `[cmd, seq, roomId, data]` |
| 服务端到客户端 | `[cmd, ts, roomId, data]`，`ts` 是服务端毫秒时间戳，回执的请求序号保留在 `data.reqSeq` |

未协商该子协议的连接使用原有 JSON 文本帧。两种连接可以同桌，跑胡子增量同步仍通过 `phzDelta` 单独协商。广播按格式复用编码结果，手牌和合法操作按各座位单独发送。

新增字段在 [短键表](protocol/keys.json) 中分配未使用的键。已发布的映射应保持稳定，以便缓存中的旧网页继续解码。数据库、快照存档和应用内部继续使用原字段名。

## 环境要求

- Rust stable（2024 edition）和 Cargo
- Node.js 20+（推荐 22）
- PostgreSQL 16，UTF-8，支持 ICU 排序规则。应用启动时执行 [schema.sql](server/schema.sql)，创建缺少的表、索引和用户名排序规则。
- 默认连接 `postgresql://127.0.0.1:5432/sandaha_game`，默认用户 `sandaha`。通过 `DB_URL`、`DB_USER` 和 `DB_PASSWORD` 配置本机数据库。已有部署可沿用原来的 `jdbc:postgresql://` 地址和 `reWriteBatchedInserts` 参数。保留相同的 `AUTH_SECRET` 可延续登录和门禁 Cookie，未配置时重启即失效。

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

默认监听 `127.0.0.1:8090`，支持 `SERVER_ADDRESS` 和 `SERVER_PORT`。前端 Vite 已代理到 8090。

```bash
cd server
cargo run --locked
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

在 `web-client` 目录运行以下前端检查。浏览器测试默认使用本机 Chrome，也可通过 `CHROME_PATH` 指定可执行文件。设置 `NO_WEBGL=1` 可检查 Canvas 回退渲染。

```bash
npm run typecheck
npm test
npm run test:browser
npm run build
```

在仓库根目录启动后端规则测试。

```bash
cargo test --locked --manifest-path server/Cargo.toml
```

测试覆盖叫分、跟牌、甩牌拒绝、抠底、六档结算、吃比、偎牌遮挡、点炮、房主转移、托管和连续对局。自动对弈包括 80 局三打哈和 160 局跑胡子，途中保存并恢复状态。

集成测试使用 Python 3.10+ 和 `websockets==13.1`。**会创建用户并写入牌局、战绩和快照**，请使用独立的 `sandaha_check` 测试库及其所有者的 `DB_USER`、`DB_PASSWORD`。在仓库根目录运行，测试脚本会自行启动和停止调试版服务。

```powershell
cargo build --locked --manifest-path server/Cargo.toml
$env:SANDAHA_TEST_DB_URL = 'postgresql://127.0.0.1:5432/sandaha_check'
$env:SERVER_PORT = '18091'
$env:GATE_PASSWORD = [guid]::NewGuid().ToString()
$env:AUTH_SECRET = [guid]::NewGuid().ToString()
python server/tests/restart.py
```

### 消息体大小对比

下面的测试对同一批消息分别编码，校验解码后的内容，并输出字节数。大厅样本包含一间三人等待房。每种玩法取 10 局，统计四家从开局快照到结算的下行消息体。跑胡子两边都启用增量同步。统计不含协议头、握手、前端资源和网络重传。

```powershell
cargo test --locked --manifest-path server/Cargo.toml sizes -- --nocapture
```

### 恢复验证与性能基准

下列两项测试需要上面配置的独立测试库，会写入牌局和战绩，默认跳过。建议在空闲的 PostgreSQL 实例上单独运行。

```powershell
cargo test --release --locked --manifest-path server/Cargo.toml db::tests -- --ignored --test-threads=1
cargo test --release --locked --manifest-path server/Cargo.toml room_throughput -- --ignored --nocapture
```

第一项在两种玩法每次操作后从数据库恢复房间，核对牌局、座位、事件序号和最终战绩，并模拟一条玩家记录写入失败，确认整次结算回滚。第二项使用固定牌序，4 个 Tokio 工作线程并发处理 8 桌三打哈和 8 桌跑胡子，每桌模拟 4 名在线托管玩家。跳过思考等待时间，计时包括决策、规则、数据库提交、消息编码和入队，不含实际网络传输或浏览器绘制。

第 0 轮预热，后 3 轮报告每秒操作数、P50 和 P95 延迟（微秒）及每次操作产生的 PostgreSQL 预写日志字节数。日志增量来自整个数据库实例，并发写入和检查点会影响结果。比较不同版本时先核对操作数和消息数。

### WebSocket 并发与规则计算

[本地压测脚本](server/tests/ws_load.py) 使用 Python 3.10+、`websockets==13.1` 和 `psutil`。请先配置上面的 `SANDAHA_TEST_DB_URL` 及测试账号。**脚本会写入测试用户、房间和战绩。** 它只连接自己启动的本机 Release 进程，使用随机端口和临时密钥。使用空闲测试库，比较不同版本时保持初始数据量、压测进程数和连接数一致。

```powershell
cargo build --release --locked --manifest-path server/Cargo.toml
python server/tests/ws_load.py --tables 256 --workers 4 --waves 6
python server/tests/ws_load.py --game paohuzi --tables 32 --seconds 10
python server/tests/ws_load.py --game paohuzi --tables 32 --seconds 10 --delta
cargo test --release --locked --manifest-path server/Cargo.toml rules_workload -- --ignored --nocapture
```

每桌四个真实连接，桌数需能被压测进程数整除。先通过 HTTP 门禁、登录并加入房间，随后并发发送心跳和快照请求。三打哈场景循环执行开局、叫分、投降结算和下一局确认，打满 8 局。跑胡子场景让四名玩家开启托管，对比每座位收到的局内更新字节数。延迟从发出请求计到客户端收到对应回复，含本机网络和客户端调度。CPU 为服务进程平均使用的逻辑核数，RSS 每 50 毫秒采样，不含压测进程和 PostgreSQL。使用 `--binary` 可选择另一份本机程序。

规则基准固定每种玩法 1,000 局，计时包含托管选择和规则执行，不依赖数据库。同一工具链下可以比较动作数量和结果指纹，核对规则优化前后的出牌和结算。

## 已实现功能

- **完整湖南标准规则**：两副去 3/4 共 92 张、80 起叫**循环来回叫**（不叫退出、未不叫可继续叫、最低 5 分、最后未不叫者做庄）、7 常主强制 ≤70、定主（含无主）、扣底、投降、单/对/拖拉机/甩牌、跟牌结构强制、毙/盖毙/垫牌、抠底（单 ×1 / 对 ×2 / k 连对 ×2k / 甩牌固定 ×1）、六档零和结算、**大光锁定快速完结**（闲家牌分−庄分≥70 或庄家余牌无分牌时提前结算，余牌不再进行）。
- **操作计时**：叫分、定主、出牌各 60 秒，扣底 90 秒。在线真人倒计时归零仅作提醒，主动托管或离线（含暂离）满 2 分钟才会代打。跑胡子的自动摸牌、偎、提、跑照常执行。
- **三打哈首出**可打单张、对子或拖拉机。只有本局三名闲家都已报副，且轮到庄家首出时，庄家才可甩主。甩主资格只看庄家身份和公开的报副记录。副牌不能甩，跟牌与垫牌仍按首门和张数处理。不合规的出牌整手拒绝，保留手牌和出牌权。
- **喊大**在当轮庄家出牌后开放。任意闲家都能手动喊一次「大」，不限出牌顺序和牌力。仅闲家收到提示，队友自行决定是否出分牌。提示随本轮结束清除。
- 首家出副牌，**断门后可以溜牌**，即使有主牌对子或拖拉机也可以溜其他副牌。能溜也能毙时，可手选或点「选副牌」「选主牌」预选，点「出牌」才提交。首门牌不足时必须先跟完，余下位置自由补牌。
- **三打哈报牌**会在首出主牌时提示「钓主」，对子、拖拉机、甩牌、毙牌、垫牌等提示随对应玩家的牌显示。菜单里的「音效与报牌」控制声音，静音和重连后仍显示牌型。
- **报副**由服务端自动判定。庄家首出主牌时，闲家跟出最后一张主牌就向全桌报副。原本无主的闲家，首次在庄家钓主时垫出副牌才报。每人每局只报一次，座位上的「副」字保留到下一局，断线重连不重复播音。
- **跑胡子报牌**在动作确认后向四家播报「吃」「碰」「偎」「提」「跑」「胡了」。起提也报「提」。重连时不补播之前的动作。关闭「音效与报牌」仍会显示桌面文字。
- **开房和匹配**支持底注 1、5、10，局数 8、16、32（默认 8 局）。快速开始按玩法、底注、局数和跑胡子红黑设置匹配。多人房满 4 位真人在线并准备后由房主开局，只有人机练习会安排 3 个 AI。
- **连续对局**每局小结显示 8 秒，所有在线真人点击「下一局」后立即发牌，否则倒计时结束自动发牌。人机练习只需自己确认。局间房间状态为 `SETTLING`，保留已结算的分数和下一局开始时间。起叫座位或庄家按玩法规则确定。打满后房间进入 `FINISHED`，展示总分榜并可查看末局详情。每局战绩写入 `t_game_record`、`t_room_score_history`，积分按房间累加，不修改个人账户余额。
- **玩家登录与战绩查询**：进入游戏前需输入用户名登录（无需密码，用户名暂不做格式限制；不存在则自动建号）；登录状态由服务端下发 HttpOnly Cookie `sd_token`，有效期 1 年，WebSocket 握手与 REST 接口均支持 Cookie 鉴权；大厅展示当前玩家，提供“我的战绩”弹窗按房间汇总/展开每局分数变化（`GET /api/v1/users/me/room-scores`，可按房间号筛选）及“退出登录”。
- **全站门禁**使用 `GATE_PASSWORD`（本地默认 `9527666`）、一次性挑战、按压时长校验和按 IP 失败限速。通过后下发有效期一年的 HttpOnly Cookie `sd_gate`。未通过时，除门禁接口外的请求和 WebSocket 握手返回 403。部署时请设置独立的访问密码。
- **房间调度**按房号或 ID 索引，候场列表按创建时间倒序返回。每桌只登记最近一次需要执行的定时操作，在线真人回合的提醒倒计时不会触发代打。广播共用一份编码结果，手牌、可选动作等私有消息按座位投递。
- **PostgreSQL 持久化**按房间串行处理操作。每次操作的事件一起提交，成功后再广播。发牌、确定庄家、定主、扣底、房主交接、结算和终止时保存 gzip 快照，局内事件序号每跨过 16 的倍数也会保存。结算事件、快照、四家战绩和个人积分在同一事务中写入。
- **跑胡子同步**在 WebSocket 登录时通过 `phzDelta: true` 协商。开局、重连、主动查询和结算返回完整快照 `2040`。局内 `2041` 按步号更新操作与倒计时，手牌、手牌数量、明牌和弃牌只发送改变的字段。客户端发现步号不连续时通过 `1009` 重新获取快照。未声明支持的客户端继续接收 `2040`。
- **重启恢复**在监听端口前批量读取 PLAYING、SETTLING 以及最近一小时更新过的 FINISHED 快照和待重放事件。更早的完赛房间及战绩仍保留在数据库中。`t_room_state.event_seq` 表示快照已包含的最后一条事件，后续事件按序号重放。备份和迁移时需一起保留 `t_room_state` 和 `t_game_event`。进行中的牌局等待首位玩家携带 `resumeRoomId` 重连，5 分钟内无人返回则终止。
- **手机牌桌横屏**。登录、大厅和等待房间跟随设备方向。手机进入三打哈或跑胡子牌桌后尝试锁定横屏，浏览器不支持或拒绝锁定时，页面自行旋转牌桌和结算弹窗。退出或暂离牌桌后解除方向锁定。桌面窗口仍按原来的宽高布局。
- **牌桌**由 PixiJS 绘制桌面、头像、牌墩、手牌、出牌、弃牌和动作动画，优先使用 WebGL，也可使用 Canvas 渲染。React 管理操作条、倒计时、房间菜单、记牌器和结算弹窗。

## 后续可迭代

- 观战与回放播放器（MinIO 归档）、房间聊天/表情
- 客户端合法牌型预置灰、提示功能已在出牌操作条实现（提示可进一步支持多解轮换）
- 移动端画质分级与性能优化
- JWT 刷新、管理后台、限流风控与压测
