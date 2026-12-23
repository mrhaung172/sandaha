# 三打哈发布手册

游戏入口为 [http://175.178.52.61:8088/](http://175.178.52.61:8088/)。现有服务器已经迁到 PostgreSQL。日常更新只用 [deploy.ps1](deploy.ps1)。

## 从 Windows 发布

在仓库根目录打开 PowerShell。SSH 默认为本机已配置的 `bsy-production`，可用 `-Server` 指定其他 SSH 配置名。发布需要 OpenSSH、tar 和 Git。构建网页需要 Node.js 20+，构建后端需要 Rust stable、Cargo 和本机链接器。

后端目标为 **Linux x86_64**。首次构建前执行 `rustup target add x86_64-unknown-linux-musl`。脚本使用 Rust 自带的 `rust-lld` 交叉链接，服务端直接运行 `app/sandaha-server`。

| 目的 | 在仓库根目录执行 |
| --- | --- |
| 仅本地测试并生成后端压缩包 | `.\deploy\deploy.ps1 -Part Backend -BuildOnly` |
| 发布前后端 | `.\deploy\deploy.ps1` |
| 只更新网页，不重启后端 | `.\deploy\deploy.ps1 -Part Frontend` |
| 只更新后端，保留线上网页 | `.\deploy\deploy.ps1 -Part Backend` |
| 构建、上传和校验，暂不切换 | `.\deploy\deploy.ps1 -StageOnly` |
| **切回上一版应用** | `.\deploy\deploy.ps1 -Part Rollback` |

若终端限制脚本执行，可以在本次进程中运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\deploy.ps1 -Part Frontend`。

1. 后端执行 `cargo test --locked` 和 Linux release 构建，前端执行 `npm ci`、类型检查和构建。PostgreSQL 集成测试需单独配置[测试库](../README.md#测试)。
2. 每次发布上传到 `/opt/sandaha/releases/<时间编号>`，校验 SHA-256 后解压。`version.txt` 记录构建时的 Git 提交和本次发布范围。`-dirty` 表示有未提交改动。单独更新时沿用当前版本的另一部分。
3. [release.sh](release.sh) 在后端文件变化时检查活动房间。进行中或结算中的牌局会阻止更新。空闲时先备份 PostgreSQL，再切换 `current` 链接并重启 `sandaha.service`，等待房间恢复。
4. 脚本检查服务状态、Nginx 返回的首页和门禁接口。失败会恢复原链接，必要时重启原后端。成功后 `previous` 指向上一个版本。
5. 使用 `-StageOnly` 后，可在服务器进入输出的版本目录，执行 `bash release.sh All`。单独上传时将 `All` 改为对应的 `Frontend` 或 `Backend`。

**现有 PostgreSQL 主机首次切换到 Rust 时会更新 systemd 单元并短暂断开连接。** 脚本将原单元备份至 `/opt/sandaha/backups/<时间>.dump.service`，安装压缩包内的 [sandaha.service](sandaha.service)，并重新加载 systemd。如果本次发布检查失败，脚本会恢复原单元和原版本链接。已有 `app.env` 和 Nginx 配置保持不变，请保留原 `AUTH_SECRET` 以延续 Cookie。

**常规回滚只适用于上一版也包含 Rust 可执行文件的情况，数据库保留最新数据。** 首次切换成功后，首次发布之前的版本不能用 `-Part Rollback` 启动。涉及不兼容表结构变更时需单独准备数据恢复方案。

## 服务器检查与备份

以下命令在服务器执行。Nginx 转发 `/api/` 和 `/ws` 到本机 8090。PostgreSQL 仅使用本机 5432，库名 `sandaha_game`，应用角色 `sandaha`。

```bash
cd /opt/sandaha
readlink current
readlink previous
systemctl status sandaha --no-pager
tail -n 30 logs/server.log
tail -n 30 logs/server.err.log
curl -fsS http://127.0.0.1:8088/api/v1/gate/status
runuser -u postgres -- psql -d sandaha_game -c 'SELECT status, count(*) FROM t_room_state GROUP BY status'
```

未通过访问门禁时 `/api/v1/health` 返回 403。通过门禁后可在同一浏览器查看该接口的 `ready`、`recoveredRooms` 和 `persistErrors`。`persistQueue` 表示正在等待或执行的持久化事务数。

| 字段 | 排查用途 |
| --- | --- |
| `ws.connections`、`online` | 当前 WebSocket 连接数与已登录用户数 |
| `ws.sentFrames`、`ws.receivedFrames` | 服务启动后发送和接收的 WebSocket 数据消息总数，包含二进制和文本两种格式 |
| `ws.sentBytes`、`ws.receivedBytes` | 发送和接收的消息体总字节数，均不含协议头。用同一时间段的字节增量除以消息数增量可得到平均每条消息的大小 |
| `ws.droppedFrames`、`ws.writeErrors`、`ws.rejected` | 发送队列投递失败、网络写入失败或超时、被拒绝的请求数 |
| `dbPool.size`、`dbPool.max`、`dbPool.available`、`dbPool.waiting` | PostgreSQL 连接池大小、上限、空闲连接和等待数 |
| `latency.login`、`latency.command` | WebSocket 登录、房间命令处理耗时，不含心跳与网络传输 |
| `latency.roomWait`、`latency.persist` | 获取房间锁的等待时间、一次持久化的总耗时（含获取数据库连接） |
| `latency.timerLag`、`latency.timerAction` | 定时任务超过计划时间的延迟和执行规则的耗时 |

延迟使用微秒，`avgUs` 和 `maxUs` 是平均值和最大值，`p50Us`、`p95Us`、`p99Us` 是从服务启动起的直方图分位上界。登录或房间命令达到 100 毫秒时，`ws.slowCommands` 累加，错误日志记录 `[slow]`、命令号和耗时。排查时结合客户端端到端延迟及同一时段计数器的增量。

备份文件在 `/opt/sandaha/backups/`。以下示例将逻辑备份恢复到独立验证库。目标库必须是新建空库，应用账号需已存在。

```bash
set -e
cd /opt/sandaha
umask 077
mkdir -p backups
file="backups/$(date +%Y%m%d-%H%M%S).dump"
runuser -u postgres -- pg_dump -Fc sandaha_game > "$file"
pg_restore -l "$file" >/dev/null
runuser -u postgres -- createdb -T template0 sandaha_restore_check
runuser -u postgres -- pg_restore --exit-on-error --single-transaction -d sandaha_restore_check < "$file"
runuser -u postgres -- psql -d sandaha_restore_check -c 'SELECT count(*) FROM t_game_record'
```

脚本保留本地 `deploy/.build/`、服务器历史版本和备份。清理旧文件前先确认 `current` 和 `previous` 各自指向的目录。发布前备份不能替代日常异机备份。

## 新服务器首次安装

仅适用于未部署过三打哈的 Linux x86_64 主机。下列路径对应当前的宝塔 Nginx 布局。先安装 PostgreSQL 16（UTF-8、ICU）、Nginx 和 OpenSSL。将 `deploy/` 中的配置和脚本放入仅 root 可访问的准备目录。先从 Windows 执行一次全量 `-StageOnly`，然后在服务器准备目录中执行以下命令。

```bash
set -e
umask 077
bash provision-postgres.sh production
install -m 600 postgres.env /opt/sandaha/app.env
printf 'AUTH_SECRET=%s\nGATE_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 12)" >> /opt/sandaha/app.env
install -d -m 755 /opt/sandaha/logs
read -r -p '输入刚上传的版本目录绝对路径 ' release
test -x "$release/app/sandaha-server"
test -f "$release/web/index.html"
ln -s "$release" /opt/sandaha/current
ln -s current/web /opt/sandaha/web
ln -s current/app /opt/sandaha/app
install -m 644 sandaha.service /etc/systemd/system/sandaha.service
systemctl daemon-reload
systemctl enable --now sandaha
install -m 644 sandaha.conf /www/server/panel/vhost/nginx/sandaha.conf
nginx -t && nginx -s reload
curl -fsS http://127.0.0.1:8088/api/v1/gate/status
```

首次启动执行编译进服务的 [schema.sql](../server/schema.sql) 创建表和索引，并初始化默认规则。环境变量名见 [app.env.example](app.env.example)。保管好 `app.env`，不要提交密钥或备份。

## 旧版 MySQL 一次性迁移

**当前服务器已完成迁移，日常发布无需执行本节。** 脚本仅针对旧版 `127.0.0.1:3307/sandaha_game` 的 14 张表。需 Python 3.10+、MySQL 客户端、PostgreSQL 16 客户端和本机 postgres 管理权限。脚本按小库设计，源数据使用上海时间。目标非空会中止。

1. 使用全量 `-StageOnly` 上传。另准备一个权限 700 的目录，放入本目录的 `cutover.sh`、`provision-postgres.sh`、`migrate-mysql.py`、`sandaha.service` 和 [schema.sql](../server/schema.sql)。保留原来的 `/opt/sandaha/app.env`、Nginx 站点和旧服务运行环境。旧环境文件需是可信的 shell 变量赋值文件。
2. 先在准备目录内的 `rehearsal/` 创建独立的 `sandaha_check` 库和角色，导入并核对行数、战绩、事件字节、快照和时间戳。在线演练期间源库可能继续写入。
3. 在准备目录内另建 `production/`，使用全新的 `sandaha_game` 目标库。**正式切换会停止三打哈服务，断开连接**，并在停服后重新备份和导入。其他项目的数据库不参与迁移。

```bash
# 在准备目录执行
set -e
umask 077
mkdir rehearsal production
(
    cd rehearsal
    bash ../provision-postgres.sh rehearsal
    set -a
    source ./postgres.env
    export PGUSER=$DB_USER PGPASSWORD=$DB_PASSWORD PGDATABASE=sandaha_check
    source /opt/sandaha/app.env
    set +a
    python3 ../migrate-mysql.py
)
# 核对无误后单独执行正式切换
cd production
bash ../provision-postgres.sh production
read -r -p '输入已上传的版本编号 ' version
bash ../cutover.sh "$version"
```

迁移保留主键、下一自增值、空值、二进制数据、访问密码和登录密钥。原配置、程序和 MySQL 压缩备份暂存在 `production/original/`。切换检查失败时脚本尝试恢复原服务。脚本不会删除 MySQL 库。验证 PostgreSQL 备份能够还原后，再按项目需要单独清理旧库、临时库和多余凭据。
