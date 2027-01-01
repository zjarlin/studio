# Std Studio

独立 Bun + Cordis 插件宿主。只接受可信代码：前后端入口与宿主同权限，SHA-256 检查完整性，不验证发布者身份。管理端仅适用于可信内网；对外提供前配置 HTTPS 和访问控制。

旧系统部门和岗位迁移见 [组织数据迁移](scripts/legacy/README.md)。这是一条离线命令，部署、插件安装和自动更新都不会触发迁移。

旧账号的组织关系仅供审核，不自动授权。管理员在「账号管理 → 部门」维护直属部门，保存后原会话失效。插件可通过只读服务 `std:departments` 查询本租户启用部门和账号的有效直属部门，不继承上级部门。停用部门时保留名单但暂停授权，重新启用后恢复；删除部门会清除对应成员关系。

切换旧系统前运行 `STD_STUDIO_URL=... STD_STUDIO_PASSWORD=... bun run check:parity`：只读检查健康、四个插件版本、租户目录、字典数量、画面发布数与 `beibo` 的设备/遥测数量；任一项不满足即以非零状态退出。

采集接管使用 `bun run cutover`，默认只做检查。执行模式必须明确列出所有旧采集容器，例如：

```bash
CUTOVER_OLD_CONTAINERS=water-treatment,water-treatment-prod \
STD_STUDIO_URL=http://127.0.0.1:48120 STD_STUDIO_PASSWORD='******' \
bun run cutover --yes
```

脚本会先检查容器外是否还有启用 `IOT_WORKER_ENABLED` 的 `src/worker.ts`，发现旧 worker 会用中文报告 PID 并中止，避免旧进程继续持有选主锁造成双写；同时会对每台设备试连，试连失败不会停旧容器。只有旧容器、旧 worker 和外部 MQTT/PLC 采集源都已完成迁移，且设备网络可达时，才允许执行 `--yes`。

工程管理器的「DB导出/导入」使用 `@zjarlin/database-transfer` 的逻辑快照：宿主把 `DatabaseTransfer` 作为 `std:db.transfer` 提供给插件，插件再经现有 `/scada-database/export` 与 `/scada-database/import` 路由暴露，操作者须为管理员；单份上限 32 MiB，恢复前必须确认覆盖。它只适用于已迁移且表结构一致的同方言 PostgreSQL 或 SQLite 数据库，不替代停服后的 `pg_dump`/`VACUUM INTO` 原生备份。

SQLite 现场库用 `bun run db:backup` 生成一致性快照（`VACUUM INTO`，校验完整性与外键，输出 SHA-256，默认保留 10 份）；`bun run db:restore <快照> [--to 路径] [--force]` 恢复或演练到新路径，执行前必须停止底座。容器以非 root 运行时，恢复时设置 `STD_DB_OWNER=1000:1000` 把库交还运行用户。切换、迁移和回滚前都先取一份快照。

## 插件源码调试

默认打开 `<壳地址>/#/<页面>` 时，壳从数据库加载已安装的 `.stdplug` 前端和后端。管理员可以把 URL 改成 `<壳地址>/?pluginDev=<本地开发来源>#/<页面>`，例如 `http://192.168.31.252:48120/?pluginDev=http://192.168.31.252:5176#/scada`：壳向该来源的 `/__std-plugin-dev` 读取插件清单和声明的后端路径，只加载该插件及其必需的、已激活的可选依赖（递归展开依赖），用本地 Vite 源码模块替换对应插件，并把该插件的 `/api/plugins/**` 请求转到同一个本地开发服务；其他已激活插件的前端不加载。开发来源必须与壳同主机或位于回环地址；非管理员、无效来源或读取失败时不启用。

## 全局任务（std:jobs）

底座在 `backend/server.ts` 提供 `JobRuntime`（包 `@zjarlin/system-job`）：

- 插件通过 Cordis `ctx.get('std:jobs')` 注册 handler、创建任务、查询快照与取消；
- 任务快照与输入落在 `platform_cache_entry` 的 `platform-job` / `platform-job-input` 命名空间，
  快照默认 1 小时、输入默认 30 分钟过期；
- 生命周期（created / started / succeeded / failed / cancelled）写入操作日志，来源为 `job.owner`；
- 宿主路由：`GET /api/jobs`、`GET /api/jobs/metrics`、`GET /api/jobs/{id}`、
  `GET /api/jobs/{id}/stream`（SSE）、`POST /api/jobs/{id}/cancel`；
- 前端进度组件：`@zjarlin/system-job/frontend/components/JobProgress.vue`（默认导出）。

## 页面助手与 Pi Agent

顶栏的页面助手默认走 Pi Agent，通过 `POST /api/agent/pi/chat` 建立 SSE，浏览器白名单工具经 `POST /api/agent/pi/tool-result` 回传。页面提示词按租户和路由保存到 `studio_agent_page_prompt`，在面板的「设置」里编辑；读取走 `GET /api/agent/page-prompt`，保存走 `PUT /api/agent/page-prompt`。管理员（含未登录的匿名超管）可修改，普通账号只能读取和使用。

操作日志页通过 `/api/operation-logs/sources` 发现壳与插件分类并分 tab 展示，插件 tab 的标题取插件制品名（`manifest.json` 的 `name`）；壳自动记录所有插件 HTTP 写请求，操作内容优先取插件标注的业务名（`x-std-operation`）或清单 `scopedActions`，不会把接口地址当操作内容；插件可用 SDK 的 `std:operation-log` 注册分类并补充领域写操作。日志默认保留 30 天，部署可用 `STD_OPERATION_LOG_TTL_DAYS`（1–3650）调整，到期后查询不可见并由后台清理，插件不能关闭过期。

壳内的 `PageAgent` 与插件 SDK 的 `std:page-agent` 使用同一个注册表，插件工具才能在顶栏面板中出现。模型凭据优先取租户手工配置，缺失字段可用服务器只读挂载的 `$CODEX_HOME/config.toml` 中当前 `model_provider` 补全；令牌只在后端读取，不进入浏览器或 SQLite。部署可用 `STD_PAGE_AGENT_MODEL` 指定默认模型，页面级配置仍可覆盖；`STD_PUBLIC_ORIGINS` 接受逗号分隔的精确 HTTPS 来源，供反代入口通过同源写请求校验，不能配置路径或通配符。语音按钮要求 HTTPS/localhost，并以 `getUserMedia` 显式申请权限后释放音轨，再交给 Web Speech API。Pi 的内置文件与命令工具始终关闭，只能执行页面注册的浏览器工具和插件后端通过 `std:agent-tools` 注册的领域工具；每轮默认 180 秒、24 次工具调用上限，超限会立即中止会话并返回明确错误。

二进制插件的 `registerPage` 可声明 `menu` 与 `actions`：壳按显式路径生成路由和导航，按 `parentName` 组装目录，并保留页面/按钮权限声明；`registerPageAgent` 与 `registerAgentTool` 分别接入当前页面助手和服务端领域工具注册表。

## 部署

开发时执行 `bun install --frozen-lockfile`、`bun run start`。Vite 将 `frontend/` 中的 Vue 单文件组件、TypeScript、Element Plus 和 UnoCSS 构建到 `dist/`，由 `backend/server.ts` 同源提供。修改前端后执行 `bun run build` 并刷新。浏览器通过 import map 与远程插件共享 Vue 和 Cordis。

壳位于 std-aio 仓库的 `studio/packages/plugin-foundation/std-studio/`，仓库根的 `bunfig.toml` + `package.json` workspace 把 `std-studio` 与 `studio/packages/**` 放进同一个工作区，通过 workspace 直接依赖 `studio/packages/**`；子模块自身不再带工作区根。`bun run build` 同时生成共享的 `dist/vue.js` 与 `dist/devtools/`：前者保留生产 DevTools 探针，后者提供页内 Vue DevTools 客户端。部署必须把 `/devtools/**` 作为静态目录返回，不能回落到 SPA 页面，也不要对它加禁止同源 iframe 的响应头。DevTools 仅管理员（含未登录的匿名超管）放行，默认不显示底部胶囊，从「设置中心 → 开发者工具」打开。

认证、路由、布局、设置、主题和市场均为 `frontend/plugins/` 中的 Cordis 插件。工作台根据 `std:layout` 注册的页面生成菜单和页签，页面 ID、市场搜索与视图状态保留在 hash 中。市场索引的可选 `icon` 键见 `frontend/plugins/layout/menuIcons.ts`。提交前执行 `bun run typecheck` 和 `bun run test`。

本地构建镜像时，在 std-aio 仓库根执行（构建上下文是仓库根，Dockerfile 在 `studio/packages/plugin-foundation/std-studio/`），并注入当前提交作为构建标识：`docker build -f studio/packages/plugin-foundation/std-studio/Dockerfile --build-arg STD_BUILD_COMMIT=$(git rev-parse --short HEAD) --build-arg STD_BUILD_TIME=$(git log -1 --format=%cd --date=format:%Y-%m-%dT%H:%M:%S) -t std-studio:local .`。镜像不再依赖发布到 npm 的插件 SDK 包。`STD_BUILD_COMMIT` / `STD_BUILD_TIME` 会同时钉进前端产物与 `/api/about`，「设置中心 → 关于」据此显示底座版本（`package.json` 版本 · commit · 构建时间）；页面资源与后端不一致时该处会提示强刷，用于确认"底座到底更新了没有"。本地 `bun run build` / `bun backend/server.ts` 不传这两个变量时，前端自动取当前 git commit，后端显示为空，属正常。

每次 MR 和 main 提交若涉及 `studio/packages/**`、根依赖或 CI 配置，std-aio 根目录 `.gitlab-ci.yml` 会执行类型检查、单测、生产构建和无网络启动验证（`verify` 与镜像里的两层 `bun install` 都用仓根 `bun.lock`）；CI 产物为 `studio/packages/plugin-foundation/std-studio/dist`。main 验证通过后，`deploy:std-studio` 会在带 `std-aio` 标签的 252 专用 runner 上按当前提交构建本地镜像，改写 Compose 部署目录的 `.env` 并执行 `docker compose up -d --wait`，随后用 `/api/about` 校验 commit；构建、启动或版本校验失败都会恢复旧镜像。该 runner 需要挂载宿主 `docker.sock`，并把 Compose 部署目录挂到容器内的同一路径。tag 流水线的部署为手动触发。Compose 部署目录下放 `docker-compose.yml`、权限 0600 的 `.env`，建立 `../xdg-data/std-studio`（归 UID 1000），`.env` 中的 `STUDIO_IMAGE` 保存当前镜像标签。升级前使用 SQLite 在线备份或停机后备份整个 `xdg-data` 目录。

配置 BIND_IP、PORT、ADMIN_PASSWORD（至少 8 字符），STD_DATABASE_URL 选择 SQLite 或 postgresql://user:password@host:5432/database；SQLite 缺省为平台应用数据目录下的 `studio.sqlite`：Linux 为 `$XDG_DATA_HOME/std-studio/studio.sqlite`（未设或为相对路径时回退到 `~/.local/share/std-studio/studio.sqlite`），macOS 为 `~/Library/Application Support/std-studio/studio.sqlite`，Windows 为 `%LOCALAPPDATA%/std-studio/studio.sqlite`（未设时依次回退到 `%APPDATA%` 与用户目录）。素材库 `STD_RESOURCE_DATABASE` 缺省同目录 `scada-resource.sqlite`。数据目录由 Compose 挂载 `../xdg-data/std-studio` 到容器内 XDG 数据目录（可用 `STD_STUDIO_DATA_DIR` 覆盖），不放进源码目录；启动时旧 `data/studio.sqlite` 与旧版 `~/.local/share/std-studio/studio.sqlite` 会自动复制到当前平台数据目录，确认后删除旧文件。切换连接不会跨库搬运数据。原 SQLite 首次启动在事务中校验并转换 Base64 归档，升级前备份并预留临时空间；回退旧镜像须同时还原旧库。只读容器须允许写入 /tmp。SAFE_MODE=1 禁止执行、安装和上传，允许卸载。

### PostgreSQL 三插件异库恢复演练

在底座源码根使用可信的本地开发 PostgreSQL 容器（单个 IPv4 端口映射，容器内 `postgres` 可通过本地套接字建库和创建角色），提供 IoT、SCADA、移动端三份可信制品，按以下顺序执行：

```bash
STD_TEST_PG_CONTAINER=pg bun run test:plugin-roles "$IOT_FILE" "$SCADA_FILE" "$MOBILE_FILE"
```

请预留测试端口 43169。脚本生成临时普通账号及两个随机库，不接受现有业务库名。源库安装插件、保存画面、写入采样、确认告警并配置单项授权后停服，通过 `pg_dump -Fc` 在内存备份，用 `pg_restore --single-transaction` 恢复到另一个空库。核对制品摘要，再从恢复库启动底座，验证三插件联动、账号隔离及角色撤销。完成后按库名、所有者和 OID 校验并清理临时库与账号。仅限小规模测试数据（归档上限 256 MiB），不替代生产备份或集群级角色、权限恢复。省略 `STD_TEST_PG_CONTAINER` 则使用临时 SQLite 库做重启测试。

### SQLite 三插件离线恢复演练

升级前记录 `docker inspect std-studio --format '{{.Image}}'` 返回的完整本地镜像 ID，保留对应镜像和受保护的部署配置。在部署目录中为默认数据库建立一致性快照，快照路径须为新的文件名：

```bash
DATA_DIR="${STD_STUDIO_DATA_DIR:-../xdg-data/std-studio}"
SNAPSHOT="$DATA_DIR/pre-upgrade-$(date +%s).sqlite"
bun -e 'import {Database} from "bun:sqlite"; process.umask(0o077); const db=new Database(process.argv[2],{readonly:true}); db.run("VACUUM INTO ?",[process.argv[1]]); db.close()' "$SNAPSHOT" "$DATA_DIR/studio.sqlite"
sha256sum "$SNAPSHOT"
```

将摘要与完整镜像 ID 单独记录在受保护的发布记录中。备份含业务数据和账号信息，不得作为客户安装包。在底座源码根运行以下命令，参数依次为记录的 `sha256:…` 镜像 ID、快照绝对路径、记录的 64 位十六进制摘要：

```bash
bash tests/integration/restore.sh "$IMAGE_ID" "$SNAPSHOT_PATH" "$SNAPSHOT_SHA256"
```

发布前可追加已启用插件的新版制品及预期摘要，演练自动升级。仅将这一个文件只读挂入断网容器，容器用户需有读取权限：

```bash
bash tests/integration/restore.sh "$IMAGE_ID" "$SNAPSHOT_PATH" "$SNAPSHOT_SHA256" "$PLUGIN_FILE" "$PLUGIN_SHA256"
```

先核验恢复后的旧版本，再通过副本的上传接口升级，不调用安装接口。升级后和重启后均核对激活版本、制品摘要、前端模块，并比较遥测首页、画面状态和移动概览响应的摘要。该检查适合保持响应不变的升级，字段或排序变化时需另行核对；不覆盖全量历史和外部设备连接。

仅用于可信快照和本地镜像。容器断网、只读，不挂载数据目录；标准输入流入 1 GiB 临时文件系统，须为快照、日志和临时文件留足空间。检查数据库完整性、外键、所有二进制制品摘要、安装及激活版本，临时管理员登录后读取前端模块、遥测、画面及移动工作台。要求三插件均启用，不适用于 PostgreSQL 或早期 Base64 库。演练不会切换线上实例。

实际回退前先停写、保留当前库及其 WAL/SHM 和当前镜像，逐项核对快照之后的写入，确认补录方案及允许的数据损失窗口。停服后将已验收快照放入新目录，恢复容器用户权限，切勿复用旧 WAL/SHM。切换到成对的旧镜像和恢复目录再启动，核对业务数据、权限及采集时间线后才恢复写入。保留原目录以便撤销切换。

## 账号与租户

默认租户 `default` 的 `admin` 使用 `ADMIN_PASSWORD`，仍支持 SDK 原有密码登录。管理员从头像菜单进入「账号管理」，新建账号时填写租户标识。账号按租户区分，密码以 Argon2id 哈希保存。编辑角色、重置密码或停用后旧会话失效。切换租户前退出登录，再输入目标租户和对应账号；同一浏览器的标签页共享会话，不要同时编辑不同租户。

操作员可以读写租户内的插件业务，不能管理账号或制品。只读用户仅允许 GET/HEAD 插件请求，使用 POST 的查询也会被拒绝。可读范围由插件进一步限制：SCADA 和移动端从 0.2.4 开始只向只读账号展示获授权的发布页，不提供草稿。页面授权不限制 IoT 独立接口。插件需始终从会话取租户，不能用请求参数覆盖；可信插件共用进程和数据库，底座不隔离恶意代码。

## 实例市场

插件仓库执行 bun make 后 bun run deploy，或者在本机市场上传同一 .stdplug。底座通过 plugin-sdk/host 连接目标库，驱动来自宿主依赖的 @zjarlin/tgm-ext，runtime_plugin_artifact 保存清单、版本、SHA-256 和 ZIP 二进制，runtime_plugin_installation 指向生效摘要。无需外部索引或 Git 凭据。仅接收可信制品，不接受 SQL 迁移文件。

首次手动安装，强依赖从本库选最新正式版，可选依赖不安装。已安装插件默认自动更新；插件市场的自动更新开关关闭后固定当前版本，上传不会替换，再次打开会立即切到本库最新版。停用仍更新但不启动，卸载保留制品和数据。激活失败恢复旧版，不回滚业务副作用。检查更新只读取本库。

每个插件在制品库中默认只保留**最新 3 个版本**（含当前运行版本；被固定/回退的旧版本不会被删），插件卡片的版本号本身就是下拉，可在这几个版本之间直接切换。保留数量在市场头部「版本保留」里改（1–20），保存在 `runtime_plugin_market_setting`，保存后立即按新值清理；`GET/PUT /api/market/settings` 是同一份设置的接口。离线桌面交付需预置干净的数据库或随附全部所需制品，不要分发生产数据。
