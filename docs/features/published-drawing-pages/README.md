# 图纸发布为侧栏页面

**状态：2026-11-15 真实宿主集成已验收；仍为部分实现，未部署。**

目标链路：保存图纸 → 发布固定版本 → 登记侧栏菜单 → 按页面权限运行 → 显式发布更新或回滚。与[一切皆图元](../everything-is-symbol/README.md)的组合、状态和弹窗能力互补，不代表整个系统已完成自举。

## 已写入的实现

- `iot-scada/ScadaPageStore` 在租户资产锁内读取草稿，核对资产修订与页面发布修订，追加不可变 JSON 版本。回滚复制历史内容为新版本，不改草稿。
- 快照包括入口 SCREEN、它引用的自定义 SYMBOL、直接绑定的 VARIABLE；内联 `symbolSnapshot` 和组合 `definitions` 保留固定内容。发布时复用图纸引用校验，依赖缺失拒绝发布。未使用图库不会进入发布响应。
- 读取发布页面只查询发布表，不调用租户 `/state` 下载资产全集。历史接口仅返回最近 100 条摘要。发布载荷上限 16 MiB。
- 权限：发布、历史、回滚需要工程权限；读取需要 `scada:page:<code>:view`、工程权限或超级权限。所有读取和写入按当前租户隔离。
- `PublishPageDialog` 提供发布、回滚、单独登记菜单。菜单路径 `/scada/published/<code>`，组件 `scada/published/index`；通过现有菜单与角色管理调整目录、排序、授权。
- `PublishedPage` 将快照交给现有 `ProjectDrawing` 运行器。租户或登录身份变化会丢弃旧响应；被 KeepAlive 隐藏时卸载运行器，重新激活再读取发布版。
- 同一组件的多个菜单使用独立路由名，避免 Vue Router 后注册者覆盖先注册者；宿主与 CLI 模板同步修改。
- PostgreSQL、SQLite 各新增 `V20261113_234500__scada_page_release.sql`，未修改历史迁移。

## 明确边界与未完成项

- 固定的是图纸与展示依赖；设备数据、接口、后端脚本和流程仍调用当前服务，不承诺整套业务代码版本冻结。读取页面权限也不替代设备写入、接口调用等既有权限。
- 本切片只运行二维入口。跨图纸导航显示明确提示，尚未把导航目标解析为另一份发布页面。
- 页面仍复用现有运行器及其依赖，编辑器/运行器代码尚未拆包；当前变量轮询仍走既有运行时接口。不能把减少首屏资产下载说成整体运行开销已解决。
- 组合图元内联定义暂未做跨实例/跨发布版本的内容寻址去重；重复实例仍有各自的渲染、状态和订阅成本。后续需要分开度量下载、编译、实例数量、轮询与回收。
- 加菜单前查询 `/system/menu/list` 避免常规重复点击；尚无服务端原子幂等创建，两个客户端同时创建仍需后端菜单唯一性治理。移动过菜单后不要再次登记同一页面。新增菜单需要宿主刷新权限/菜单后才能出现。
- 角色授权沿用现有管理操作，不因发布自动扩大用户权限。
- 访问令牌在登录时固化权限声明：角色授权后，同一会话刷新页面会更新侧栏菜单，但接口仍按旧令牌判定，
  需要重新登录才获得新页面权限。宿主验收显式分成「同会话菜单刷新」与「重新登录后可读」两步；
  这是现有认证语义，不是发布页渲染缺陷。
- 宿主验收脚本会向隔离库写入带随机后缀的图纸、发布记录、菜单、角色和用户，不自动清理；
  为防止误写，只接受回环地址，只能对一次性隔离库执行。
- 尚无 ETag/按版本缓存、发布清理策略、依赖预编译、跨页运行状态契约和编辑器自举。

## 验收结果（2026-11-15，182 隔离检出）

构建/测试机为 182 TeamCity 隔离目录 `/root/ci/wt-accept-20261115/build`，本机未安装依赖、未运行应用。
组件夹具使用 182 上的 Chrome `156.0.8078.47` 与 `xvfb-run -a`；真实宿主集成使用 Playwright
headless shell `151.0.7922.34` 直接运行，无需 Xvfb。夹具项的 HTTP 边界仍是脚本内夹具，宿主项走真实
UI、Controller 和隔离库。

| 项              | 命令                                                                                                                                                                 | 结果                                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 类型            | `npm run test:published-pages:types`                                                                                                                                 | EXIT=0                                                                                                                                                                                                       |
| 浏览器正样本    | `CHROMIUM_PATH=<chrome> xvfb-run -a npm run test:published-pages:browser`                                                                                            | **5/5 PASS，EXIT=0**                                                                                                                                                                                         |
| 浏览器负样本    | `CHROMIUM_PATH=<chrome> PUBLISHED_PAGE_ARTIFACTS=artifacts/published-pages-negative xvfb-run -a node scripts/verify-published-pages.mjs --negative-missing-snapshot` | EXIT=1，仅红预期检查：`FAIL 发布页面使用快照且不请求资产全集 — 发布页面画布在 5000ms 内未出现`（`ERR_ASSERTION`）；结果记录 `snapshotError="已发布页面缺少图纸"` 并留下 `published-invalid.png`              |
| Kotlin 全量     | `LC_ALL=C.utf8 LANG=C.utf8 ./studio/kotlin test -m iot-scada`                                                                                                        | **172 found / 2 skipped / 170 successful / 0 failed，EXIT=0**                                                                                                                                                |
| PostgreSQL 契约 | 临时 `postgres:16-alpine`（127.0.0.1:32770，一次性 schema）设 `IOT_TEST_JDBC_URL` 后 `./studio/kotlin test -m iot-scada --include-classes=…PostgresScadaAssetTest`   | **1/1 successful，0 failed，EXIT=0**（6.0s）                                                                                                                                                                 |
| 宿主全量        | `npm test`、`npm run test:catalog`、`npm run build`                                                                                                                  | 全部 EXIT=0：`npm test` **150 pass / 0 fail**（1.07s）、`test:catalog` **18 pass**（2 文件）、`build` EXIT=0（`built in 1m 30s`）                                                                            |
| 真实宿主正样本  | `PUBLISHED_PAGES_ARTIFACTS=<dir> CHROMIUM_PATH=<headless-shell> node scripts/verify-published-pages-host.mjs`                                                        | **20/20 PASS，EXIT=0**；170 条 `/admin-api` 请求均与 UI 同源，13 张截图，无 pageerror / console error                                                                                                        |
| 真实宿主负样本  | 同上加 `--negative-alpha-color`                                                                                                                                      | 前 6 条通过、EXIT=1；只有第 7 条「未授权用户打开 alpha 并看到红色快照」失败（首个失败即中止，后续未执行），期望 `blue`、实际 `red`；留下 `user-alpha-v1-failure.png` / `.json`，无 pageerror / console error |

覆盖明细：

- `ScadaPageStoreTest` 两条用例均执行：快照依赖裁剪/缺失引用拒绝；SQLite 发布→CAS 冲突→历史→回滚→权限拒绝→租户隔离→连接重开。
- `ScadaAssetStoreTest` 的 `testApplication` 用例通过真实 `IotScadaAssetController.install` 覆盖
  `POST /pages`、`GET /pages/{code}`、`GET /pages/{code}/history`、`POST /pages/{code}/rollback`，
  并断言普通页面权限读不到别的页面、也读不到历史（`code:403`）。
- `PostgresScadaAssetTest` 在一次性 schema 内跑完整迁移链，并调用与 SQLite 相同的 `verifyPagePublication` 契约断言；
  结束后 `DROP SCHEMA … CASCADE`。该用例默认按 `IOT_TEST_JDBC_URL` 跳过，不能写成“默认全量已含 PG”。
- 2 条 skipped：上述 PG 用例（已单独跑通）、以及需要 `SCADA_SOURCE_ARTIFACTS` 的源码资产导入用例（与本切片无关）。

环境注意：182 的 `LC_ALL=zh_CN.UTF-8` 指向不存在的 locale，JVM 回落到 `ANSI_X3.4-1968`，
Kotlin 编译器写含中文的测试输出路径时报 `InvalidPathException: Malformed input`（表现为“删不掉 `kotlin-output/site`”）。
必须用 `LC_ALL=C.utf8 LANG=C.utf8` 运行，这不是代码缺陷。

浏览器 5 条均为生产组件 + 夹具 HTTP：真实输入发布并阻止重复菜单、发布页只读快照不请求资产全集、
同组件两页面切换与浏览器回退/刷新、KeepAlive 隐藏页停止轮询、读取失败显示错误并可重试。
它不覆盖宿主 `installMenuRoutes`，也不证明真实后端发布链路。

真实宿主 20 条在隔离栈 `/root/ci/wt-accept-20261115` 完成，经真实 UI 登录、`/admin-api` 和隔离数据库：

- 管理员读取真实租户资产；保留既有 `SCREEN` 后追加 alpha/beta，分别发布为 revision 1 并登记两个菜单。
- 两个菜单在管理员侧栏并存；管理员打开 alpha 看到红色 `#d03030` 快照。
- 未授权角色只看到 alpha，beta 菜单不存在；直开 beta 被路由拒绝，读取接口返回 HTTP 200 + `code:403`。
- 授权 beta 菜单后，同一登录会话刷新侧栏即出现两个菜单。
- 重新登录的普通用户会话可读 alpha 与 beta，分别看到红、蓝 `#3050d0` 快照。
- 从侧栏进入 keepAlive 的 alpha：可见时相邻两轮都读取该页专属设备探针（`GET /iot/device/assembly/latest?id=`），
  切到 beta 后跨过两个 2000ms 周期探针计数保持不变（5→5，隐藏页不再轮询），此时 `.published-page` DOM 仍只有 1 个；
  返回 alpha 重新读取发布版（页面读取计数 2→3，恰好 +1）并恢复轮询（探针 5→8），红快照重新出现。
- 浏览器回退到 alpha、前进到 beta、刷新仍停在 beta，三次都重新读取对应发布版本。
- 保存草稿后同一时刻的两份证据分离：`/state` 里草稿已是绿色 `#20a060`，`GET pages/<alpha>` 仍是 revision 1
  的红色 `#d03030`，UI 也仍显示红快照；显式发布 revision 2 后才切换成绿色。
- 回滚 revision 1 产生 revision 3 并显示红色快照，而 `/state` 的草稿仍是绿色，证明回滚不写草稿。
- 旧发布修订（`expectedRevision: 1`）与旧草稿修订（`expectedStateRevision: 1`）都被拒绝为 HTTP 200 +
  `code:409`，历史仍为 `['3','2','1']`，没有追加发布记录。
- 发布响应恰好只有 `SCREEN:<alpha>` 一项资产，远少于租户全集；运行期所有用户上下文都没有请求
  `/iot/scada-asset/state`，运行器不补取租户资产全集。
- 170 条 `/admin-api` 请求全部来自 UI 同源；所有页面无 pageerror 与 console error。
- 颜色断言按 `.project-drawing` 截图 bbox 的中央区域采样，主导色覆盖率要求不低于 0.8。

首轮真实宿主在第 8 项 beta 超时，精确定位为旧令牌权限而非页面渲染：角色授权后刷新，beta 菜单已经出现，
但同一会话请求 `GET /iot/scada-asset/pages/<beta>` 仍返回 `{"code":403,"msg":"没有此页面的访问权限"}`，
页面按权限显示拒绝提示。证据见 `/root/ci/wt-accept-20261115/evidence/published-pages-host/probe-exact-grant-beta.json`。

回填 KeepAlive 生命周期断言时首轮 r8 在第 2 项失败：隔离租户 2002 没有任何水处理设备，alpha 快照没有可轮询的
`binding.deviceId`。脚本改为先按真实 `GET /iot/device/page` 逐台试 `assembly/latest`，仍无可用设备就在该租户
创建一台最小验收设备（`accept_probe_<run>`，只建主记录，由数据库触发器建图节点，不写装配、不触发采集或指令）。
失败现场见 `/root/ci/wt-accept-20261115/evidence/published-pages-host-r8-probe-missing/`。

证据（182）：

- 日志 `/root/ci/wt-accept-20261115/logs/published-pages-browser-20261115-r3.log`、
  `published-pages-negative-5-20261115.log`、`published-pages-kotlin-r3-20261115.log`、`published-pages-pg-20261115.log`、
  `ui-test-20261115-r2.log`、`ui-catalog-20261115.log`、`ui-build-20261115-r2.log`；
- 宿主日志 `/root/ci/wt-accept-20261115/logs/published-pages-host-r9.log` 与
  `published-pages-host-r9-negative.log`（历史：`…-r8.log` / `…-r8-negative.log`、`…-r7.log`）；
- 产物 `build/ui/artifacts/published-pages/`（`results.json`、`published-alpha.png`）、
  `build/ui/artifacts/published-pages-negative/`（`results.json`、`published-invalid.png`）、
  `evidence/published-pages-host-r9/`（`results.json` + 13 张截图，20/20 PASS）与
  `evidence/published-pages-host-r9-negative/`（`results.json` + 失败截图/现场 JSON，前 6 条 PASS、第 7 条按预期红）；
- JUnit XML 副本 `/root/ci/wt-accept-20261115/evidence/published-pages/pg-report/`。

### 负样本口径修正

1. 首轮失败点是 `page.goto(#/edit)` 30s 超时（Vite `optimizeDeps` 首帧重编译），与「发布响应缺 assets」无关 → **假负样本**。
2. 重试两轮失败点变成 `locator.waitFor` 30s `TimeoutError`：确实由缺图纸触发，但脚本崩在堆栈里，没有具名断言，
   同样不合验收口径。
3. 改 `ui/scripts/verify-published-pages.mjs`：新增 `expectVisible()` 把 `TimeoutError` 转成 `assert.ok` 具名断言
   （非超时异常照常抛出），负样本等待缩短到 5s；`check()` 失败时先打印 `FAIL <名称> — <原因>`；
   负样本先断言错误提示出现并把 `snapshotError` 写进 `results.json`，再断言画布存在（预期红）。
4. 改后复跑：负样本只红第 2 条检查、退出码 1，且 `snapshotError` 为「已发布页面缺少图纸」；
   正样本仍 5/5、EXIT=0，说明脚本改动没有放宽既有断言。
   `pageViewState()` 在 `assets` 缺失时抛「已发布页面缺少图纸」，页面渲染错误态而不是画布，这正是负样本应捕获的行为。

## 未完成项

- 公网部署验收未做；真实宿主验收只覆盖 182 隔离栈，不替代生产部署验证。
- CLI 模板生成链路已于 2026-11-13 退役，原先“模板生成后安装/检查/构建”的验收条目不再适用；
  新宿主应按当前装配入口（`pageCatalog` + 宿主路由）验收，而不是等待脚手架。
- 本切片只运行二维入口，跨图纸导航只给提示；运行器仍未拆包，变量轮询仍走既有运行时接口。
