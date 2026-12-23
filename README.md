# 湖湘牌局 · 三打哈与跑胡子

支持四人三打哈和四人跑胡子，共用大厅、房间、托管、断线恢复和本房积分。后端使用 Java 21、Spring Boot 3 和 PostgreSQL，前端使用 React、PixiJS 8、TypeScript 和 Vite。三打哈的开发方案见 [技术方案](./三打哈棋牌游戏技术方案.md)。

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
├─ server/                        # Maven 多模块（JDK 21）
│  ├─ game-common/                # 纯 Java 规则内核：牌/牌型/跟牌生成/甩牌/抠底/结算/状态机 + 单元测试
│  └─ game-server/                # Spring Boot + WebSocket：房间 Actor、L1 AI、异步落库、恢复、协议
│     ├─ src/main/resources/application.yml   # 端口 8090、PostgreSQL、持久化与恢复配置
│     └─ src/main/resources/schema.sql        # PostgreSQL 建表和索引
└─ web-client/                    # React 19 + PixiJS 8 + TypeScript
   ├─ src/
   │  ├─ main.tsx / App.tsx          # H5 入口、微信引导、访问验证与页面切换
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

在 `web-client` 目录运行以下前端检查。浏览器测试默认使用本机 Chrome，也可通过 `CHROME_PATH` 指定可执行文件。设置 `NO_WEBGL=1` 可检查 Canvas 回退渲染。

```bash
npm run typecheck
npm test
npm run test:browser
npm run build
```

在仓库根目录启动后端规则测试。

```bash
cd server
mvn -pl game-common -am test
```

覆盖：发牌/牌型（含 6677 非法、无主 7777 非拖拉机）、跟牌结构降级、毙/垫/甩牌最大性与拒绝重选、叫分与 7 张常主强制叫分、抠底倍数（甩牌固定 ×1）、结算六档边界、零和校验、投降，以及 40 局 4 机器人随机自对弈整局校验。

PostgreSQL 集成测试会写入测试数据，使用独立的 `sandaha_check` 数据库。以该库所有者的 `DB_USER` 和 `DB_PASSWORD` 运行以下命令。未提供测试地址时，仅跳过这项集成测试。

```powershell
# 在仓库根目录执行
$env:SANDAHA_TEST_DB_URL = 'jdbc:postgresql://127.0.0.1:5432/sandaha_check?reWriteBatchedInserts=true'
mvn -f server/pom.xml clean verify
Remove-Item Env:SANDAHA_TEST_DB_URL
```

## 已实现功能

- **完整湖南标准规则**：两副去 3/4 共 92 张、80 起叫**循环来回叫**（不叫退出、未不叫可继续叫、最低 5 分、最后未不叫者做庄）、7 常主强制 ≤70、定主（含无主）、扣底、投降、单/对/拖拉机/甩牌、跟牌结构强制、毙/盖毙/垫牌、抠底（单 ×1 / 对 ×2 / k 连对 ×2k / 甩牌固定 ×1）、六档零和结算、**大光锁定快速完结**（闲家牌分−庄分≥70 或庄家余牌无分牌时提前结算，余牌不再进行）。
- **操作计时**：叫分、定主、出牌各 60 秒，扣底 90 秒。在线真人倒计时归零仅作提醒，主动托管或离线（含暂离）满 2 分钟才会代打。跑胡子的自动摸牌、偎、提、跑照常执行。
- **三打哈出牌**：不合法的出牌整手拒绝，甩牌失败不拆牌、不换人。每轮庄家出牌后，任意闲家都能手动喊一次「大」，不限出牌顺序和牌力。仅闲家收到提示，队友自行决定是否出分牌。提示随本轮结束清除。
- 首家出副牌，**断门后可以溜牌**，即使有主牌对子或拖拉机也可以溜其他副牌。能溜也能毙时，可手选或点「选副牌」「选主牌」预选，点「出牌」才提交。首门牌不足时必须先跟完，余下位置自由补牌。
- **三打哈报牌**会在首出主牌时提示「钓主」，对子、拖拉机、甩牌、毙牌、垫牌等提示随对应玩家的牌显示。菜单里的「音效与报牌」控制声音，静音和重连后仍显示牌型。
- **跑胡子报牌**在动作确认后向四家播报「吃」「碰」「偎」「提」「跑」「胡了」。起提也报「提」。重连时不补播之前的动作。关闭「音效与报牌」仍会显示桌面文字。
- **开房和匹配**支持底注 1、5、10，局数 8、16、32（默认 8 局）。快速开始按玩法、底注、局数和跑胡子红黑设置匹配。多人房满 4 位真人在线并准备后由房主开局，只有人机练习会安排 3 个 AI。
- **连续对局**每局小结显示 8 秒，所有在线真人点击「下一局」后立即发牌，否则倒计时结束自动发牌。人机练习只需自己确认。局间房间状态为 `SETTLING`，保留已结算的分数和下一局开始时间。起叫座位或庄家按玩法规则确定。打满后房间进入 `FINISHED`，展示总分榜并可查看末局详情。每局战绩写入 `t_game_record`、`t_room_score_history`，积分按房间累加，不修改个人账户余额。
- **玩家登录与战绩查询**：进入游戏前需输入用户名登录（无需密码，用户名暂不做格式限制；不存在则自动建号）；登录状态由服务端下发 HttpOnly Cookie `sd_token`，有效期 1 年，WebSocket 握手与 REST 接口均支持 Cookie 鉴权；大厅展示当前玩家，提供“我的战绩”弹窗按房间汇总/展开每局分数变化（`GET /api/v1/users/me/room-scores`，可按房间号筛选）及“退出登录”。
- **全站访问密码门禁**：首次访问必须先输入访问密码（默认 `9527666`，可通过配置 `app.sandaha.gate.password` / 环境变量 `GATE_PASSWORD` 修改），并点击“确认真人”（一次性挑战 + 按压时长校验 + 按 IP 失败限速，防机器人扫描/爆破）；通过后下发 HttpOnly Cookie `sd_gate` 保持 1 年。未通过前，除 `/api/v1/gate/*` 外所有 REST 接口与 `/ws` WebSocket 握手均返回 403，前端也只展示访问验证页；已通过浏览器再次打开自动跳过验证。
- **异步落 PostgreSQL**：有界 `PersistQueue` + 单写线程按 50ms / 100 条批量写 `t_game_event` 与 `t_room_state`（gzip 快照），关键节点等待刷盘；结算幂等写 `t_game_record`（房间积分保存在快照座位中）。
- **重启恢复**：启动时从 `t_room_state` 恢复 PLAYING/FINISHED 房间并继续倒计时；恢复完成前拒绝登录；客户端重连自动携带 `resumeRoomId` 并拉取快照。
- **手机牌桌横屏**。登录、大厅和等待房间跟随设备方向。手机进入三打哈或跑胡子牌桌后尝试锁定横屏，浏览器不支持或拒绝锁定时，页面自行旋转牌桌和结算弹窗。退出或暂离牌桌后解除方向锁定。桌面窗口仍按原来的宽高布局。
- **牌桌**由 PixiJS 绘制桌面、头像、牌墩、手牌、出牌、弃牌和动作动画，优先使用 WebGL，也可使用 Canvas 渲染。React 管理操作条、倒计时、房间菜单、记牌器和结算弹窗。

## 后续可迭代

- 观战与回放播放器（MinIO 归档）、房间聊天/表情
- 客户端合法牌型预置灰、提示功能已在出牌操作条实现（提示可进一步支持多解轮换）
- 移动端画质分级与性能优化
- JWT 刷新、管理后台、限流风控与压测
