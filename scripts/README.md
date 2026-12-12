# studio/scripts

平台侧脚本：应用通过 `studio` 子模块共享，不在各自仓库里复制第二套。

| 目录 / 文件 | 内容 |
| --- | --- |
| `deploy/` | 发布套件的**唯一实现**：发行引擎 `deploy.sh`、宿主初始化 `bootstrap.sh`、站点模板 `nginx.conf`、`host-deploy.sh.tpl`、`templates/` 两个 env 模板、回归测试 `deploy.test.sh`。**不含运行编排模板**：镜像 / command / healthcheck / 网络属于应用，由应用模板 + `RUNTIME_RESTART_COMMAND` 钩子提供（套件自带的旧模板已于 2026-11-30 删除，它记录的还是退役的 JVM 形态） |
| `feature-package-check/` | 功能包自包含门禁：一个功能 = 一个包 = 装一个依赖就完整组装（入口契约、半成品包、依赖声明、平行目录、跨切片引用、悬空引用），见该目录 README |
| `scada-symbols/` | 工业图元种子生成器：读 `migrations/fixtures/scada-symbols/` 下的夹具（批 1 `industrial-symbols.json` 254 条、批 2/3/4 `industrial-symbols-batch<N>.json` 各 108 条；`plans/` 是批次清单、`src/batch<N>/` 是人写的 SVG 源），按 `seed-format.mjs` 的 `SEED_BATCHES` 生成 iot-scada 的 PostgreSQL + SQLite 迁移（`iot_scada_asset`，`kind='SYMBOL'`，tenant 0）；`--check` 判定产物是否过期（EXIT 1），`--batch 1\|2\|3` 限定单批。批 2 / 批 3 的源是 `compile-symbol-sources.mjs --batch N`（SVG→parts+像素验收）与 `merge-symbol-batch.mjs --batch N`（按 `plans/batch<N>-plan.json` 合并；`merge-symbol-batch2.mjs` 只是薄壳）。**所有 SQL 不得手改**；`audit-batch-fixture.mjs --batch N` 独立复核合并产物（清单顺序、名称、生产校验器逐条、与批 1 无撞码、验收证据齐，证据路径按批次解析）；`audit-batch-canvas-export.mjs --batch N` 走生产导出引擎 `scada-kernel/frontend/graphics/scene-core.mjs` 复核「放置 → 逐端口连线（批 2：239 端口、批 3：272 端口全解析）→ 导出 SVG → Chrome 按 bbox 区域采样」，含三条负样本；必须复用 `ui/scripts/scada/resolve-dependencies.mjs` 别名钩子，不要另写几何实现 |
| `frontend-architecture-check/` | 前端分层门禁：`.vue` 里不许有类型/模型/接口定义，也不许直连传输层；页面按 `useService(shared token)` 取服务，HTTP 默认实现在各包 `backend/`。见该目录 README 与 `docs/features/frontend-layering` |
| `composition-check/` | 页面组合的度量与判据：**页面不等于 `frontend/views/**`**（`ProjectWorkspace.css` 459 行、`PluginMarketPanel` 323 行都在 views 之外，只被一行路由壳挂载），`<style src>` 的两种写法都要跟随解析，`variant` 死分支要按调用点可达性求不动点（`SymbolLibraryList` 的 `inline` 支只在 `ProjectSymbolLibrary` 的死分支里被调用）。当前只落度量 `metrics.mjs` 与内核 `analyze.mjs`（30 条夹具，含 `classifyStyle` 的组件库四桶分类：`ui-kit` 773 行 CSS 按声明计 420 条，其中 351 条可原子化 = 布局 213 + 皮肤 138），门禁 `cli.mjs` 与九条规则（C1–C9）在批 0 跟进，见 `docs/features/page-composition` |
| `component-docs/` | 组件文档门禁，七条：每个 `frontend/components/<component-name>/`（或分组 `components/high-level/<component-name>/`，分组只允许一层，分组目录自身不算组件）必须有 README；截图必须是组件自己 `docs/*.png`；每张图都要被 README 引用；不许图片指向集中目录；没有图必须写明原因；包级 README 必须登记每个组件（有文档但索引里点不到等于没有）；README 表格里的 prop / 事件名必须在源码里真实存在（改名后没同步文档 = 读者按文档写不生效）。挂进 `bun run test`（`test:component-docs`）；回归测试 `index.test.mjs` 给每条规则配了坏样例 |
| `naming-check/` | 命名门禁，五条：包名 `package.json` 的 `name` 必须 kebab（`@zjarlin/iot-alert-ui`，不是 `iotAlert-ui`）；组件目录 `components/<component-name>/` 与 `components/high-level/<component-name>/` 必须 kebab；`.vue` 文件名必须 Pascal（`index.vue` 只留给文件式路由）；`defineOptions({ name })` 必须等于文件名，且单组件目录的目录名必须等于 `kebab(文件名)`（`dict-tag/DictTag.vue`）；`system-services/**` 的每一层目录名不得含大写（`system/sms/sms-channel/`）。分工是「目录/包名 = 包标识 → kebab，组件名 = 类型名 → Pascal」，两者由 `kebabOf()` 可逆对应。`views/**` 的页面目录名是后端 `system_menu.component` 键，改名要连带迁移，例外台账与迁移步骤写在该目录 README。挂进 `bun run test`（`test:naming`），只读不写文件；回归测试 17 条含每条规则的坏样例 |
| `new-package/` | 新功能包的**最小模板**与依赖 `catalog` 工具：`index.mjs` 按四类半边（`ui` / `ui-backend` / `backend` / `shared`）渲染目录骨架，`catalog.mjs --emit/--check` 生成/核对根 `package.json` 的 `catalog` 与 `catalogs.peer`，`frequency.mjs` 现算「哪个包名被多少份清单声明」。频率数字与本仓 84 份清单的**空交集**是该目录 README 的入口（模板「最小」= 模板文件真的 import 了什么，不是「最常见」）。见该目录 README |
| `verify-submodule-pin.sh` | 父仓 `studio` gitlink 必须已推送到共享远端；否则干净 agent 的 `git submodule update` 直接失败 |

应用仓库的 `scripts/` 只需薄封装（`deploy.sh` / `bootstrap.sh` / `host-deploy.sh`），照本目录的
`.tpl` 复制后改名，转调本目录。改发布行为只改这里。

「脚手架」在本目录有两个不相干的东西，不要混：**发布套件**的生成器已于 2026-11-14 下线
（应用不再自动生成 `scripts/deploy*`，只照 `.tpl` 复制）；**功能包**的骨架生成器是
`new-package/`，它生成的是 `studio/packages/**/<pkg>` 里的源码目录，与发布无任何关系。

## 契约（运行目录 `.env` 是唯一默认值来源）

| 变量 | 含义 |
| --- | --- |
| `APP_ID` | 应用标识；同时决定容器名与站点 `/srv/<APP_ID>` 挂载点 |
| `APP_RUNTIME` | `compose`（套件起容器）或 `systemd`（宿主单元托管） |
| `NGINX_MODE` | `managed`（渲染套件站点模板）或 `external`（站点由应用维护） |
| `APP_PORT` / `WEB_PORT` / `APP_IMAGE` / `WEB_IMAGE` | compose 运行态的端口与镜像 |
| `APP_SERVICE` | systemd 运行态的单元名 |
| `APP_ENV_FILE` / `APP_BACKEND_KIND` / `APP_BACKEND_FILE` / `APP_BACKEND_LINK` / `WEB_STATE_DIR` / `WEB_ROOT` | 应用环境、后端制品形态（`elf`/`jar` 兼容档）、安装名、systemd 链接名、宿主发行根、容器内挂载根 |
| `HEALTH_ATTEMPTS` / `RELEASE_KEEP` | 验收窗口与保留的发行数量 |

回归测试：`bash scripts/deploy/deploy.test.sh`（纯文件系统，不碰 systemd/docker）。

## 宿主安装（每台部署机只做一次）

```bash
# 1) 宿主 sudo 包装：把「校验参数 + 以 root 执行仓库脚本」收敛到一个文件
install -m 755 <repo>/scripts/host-deploy.sh /usr/local/sbin/<app>-deploy
echo 'teamcity-agent ALL=(root) NOPASSWD: /usr/local/sbin/<app>-deploy *' \
  > /etc/sudoers.d/<app>-deploy && chmod 440 /etc/sudoers.d/<app>-deploy

# 2) 运行目录的部署参数（0600）；compose 运行态还需要 .app.env
sudo bash <repo>/scripts/bootstrap.sh
```

## 为什么 compose 运行态的「发行身份」要进服务定义

绑定挂载源写的是 `<运行目录>/backend/current/<后端制品>`（Bun ELF 形态是 `backend`）。Docker 在**创建容器时**
就把 `current` 这个符号链接解析成具体 inode，之后切链接不影响已存在容器；而发行目录里的
文件是 `install` 原地重写（inode 不变）。渲染出的 `docker-compose.yml` 各次发布若完全相同，
`docker compose up -d` 会判定 no-op，**新后端制品永远不生效**，而健康/登录/首页三段验收在旧进程上
照样通过 —— 发布报成功但运行态没换（2026-10-30 实际踩到，某应用后端三次发布全属此例）。

因此**应用侧的编排模板**渲染 compose 时，必须把**现役后端发行号**（`code-studio.backend-release`）
与**渲染后站点配置的哈希**（`code-studio.web-config`）写进服务定义：任一变化即触发真正的容器重建。
身份取自现役链接而非本次 `release_id`，所以正向发布与回滚都取到正确值。

套件本身不再渲染 compose —— 2026-11-30 起，`deploy.sh` 只调用 `RUNTIME_RESTART_COMMAND`
（`water-treatment` 的实现是 `scripts/deploy-runtime.sh`：先按当前 `current` 链接重渲染
仓库根的 `docker-compose.yml`，再 `docker compose up -d`）。这条约束因此由应用模板守住，
`deploy.test.sh` 只断言套件不再自带编排、且回滚仍走同一条 `restart_runtime`。

发布收尾另有**端上实测**：核对容器 label 是否等于本次发行号，不等即判失败并回滚。
只信任 HTTP 200 会漏掉「旧进程仍在服务」这一类假阳性。systemd 运行态不受此缺陷影响
（链接切换后由 `systemctl restart` 重新 exec），其断言核对后端制品链接指向。

## 换实现时必须同步宿主

`/usr/local/sbin/<app>-deploy` 是**安装出来的副本**，不随仓库自动更新。改了
`host-deploy.sh.tpl` 或变量名（例如 `WATER_REVISION` → `REVISION`）后，
记得重新 `install` 一次，否则流水线会在部署步骤报「缺少发行 revision」。
