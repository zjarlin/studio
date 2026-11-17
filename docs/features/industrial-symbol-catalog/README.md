# 工业图元目录存数据库（定义是数据，不是代码）

**状态：2026-11-18 已实现并已在 182 生产库落地（第一批 254 条 + 第二批 108 条 + 第三批 108 条 + 第四批 108 条 = 593 条 SYMBOL / 578 条内置）。**
本机静态验收全绿（`npm test` 同组 glob 592/592、`test:catalog` 40/40、`vue-tsc -p tsconfig.symbol-composition.json` EXIT 0、六条符号脚本全绿）；
PG 侧既有等价 schema 实测，也有**生产库真执行**（批 2 / 批 3 / 批 4 各 108 条资产 / 108 条 CREATE 历史 / 108 个图元节点，重跑幂等，digest 全量可复算）；
浏览器侧在公网 `https://water-treatment.lyokm.cn/admin/#/scada/symbols` 实测「共 593 个全局图元」且后三批逐条渲染（批 4：593 张卡片、108 条全在列、0 mismatch）。
182 侧同日补齐：`./kotlin test -m iot-scada` **176/176 通过**（含本主题五例），故规格标签从 `@implemented-unverified` 改为 `@verified`。
原先挂着的三项也已补齐（2026-11-18）：画布放置/连线/导出 SVG 由 `audit-batch-canvas-export.mjs --batch N` 走生产导出引擎验通
（批 2：239 个端口全部可解析、57 条连线、803 个唯一 `data-scada-id`、76/76 着色；批 3：272 个端口全部可解析、69 条连线、984 个唯一 `data-scada-id`、92/92 着色）；
`test:symbol-library:browser`（7/7）与 `test:global-symbols:browser`（9/9）在 182 用当前源码全 PASS；
`verify:page-catalog` 同轮在 182 跑通（真实工作树 274 条）。详见文末验收状态表。
迁移、夹具、脚本与文档已提交并推送 `main`：Studio **`dcc99008`**（`feat(iot-scada): 图元库扩到 470 条…`）
与宿主 **`34bb462`**（`chore(studio): 指针推进到 dcc99008…`）交付前三批；批 4 由 Studio **`5eb95b98`**
（`feat(iot-scada): 图元库扩到 578 条…`）交付并推送。
**尚未部署**：构建机 TeamCity 停机，前端产物与后端制品未重建；批 4 的迁移是 psql 直执落库的，
jar 里还没有这条迁移，下次发布时 Flyway 会重跑幂等 `DO`（零变化）并补记 history 行。

范围：把 578 条工业图元（第一批 254 条：`machines` 34 / `valves` 38 / `vessels` 26 / `treatment` 64 /
`instruments` 48 / `pipes` 44；第二、三、四批各 108 条：均为六分类各 18）从 `studio/packages/common/canvas-kernel/src/catalog/catalog.mjs`
的硬编码字面量，迁成 `iot_scada_asset` 里 `kind='SYMBOL'`、`tenant_id=0` 的全局资产：
几何由 PostgreSQL 与 SQLite 各**四批项目内迁移脚本**交付，前端与画布内核只按 `code` 引用。

负责人：`@owner-canvas`（画布内核协议、前端注入、种子夹具与生成器）与后端 `iot-scada` 共同维护。

## 为什么必须落库

图元是**内容**，不是**行为**：578 条几何合计约 654 KB 字面量（284142 + 122418 + 125766 + 137899 字节原文，共 670225 字节），只有数据没有分支。写在 `.mjs` 里有四个具体代价：

1. **改一条要发一次版**：调一个阀门形状就得改代码、跑构建、重新部署整套前端；
2. **事实源分裂**：库里已有 `iot_scada_asset.kind='SYMBOL'` 的完整资产系统（版本、历史快照、租户、只读保护），
   代码里再放一份就等于同一概念两套实现，且没有任何一致性约束；
3. **无法按部署裁剪**：不同现场要的图库不一样，代码打包死了只能全带或全不带；
4. **不可审计**：谁在什么时候把哪个图元的几何改成什么样，资产历史表能回答，代码字面量回答不了。

落库后仍然保留「代码里那份」的部分只有**协议**：分类/状态常量、`validateSymbolDefinition`、`findSymbol`。
规则与形状校验留在代码里是对的——那是行为，不是内容。

## 数据流

```
fixtures/industrial-symbols.json          ← 第一批事实源（254 条，开发时编辑这里）
fixtures/industrial-symbols-batch2.json   ← 第二批事实源（108 条，由 6 组 SVG 源合并生成）
fixtures/industrial-symbols-batch3.json   ← 第三批事实源（108 条，同上，另一份 SVG 源）
fixtures/industrial-symbols-batch4.json   ← 第四批事实源（108 条，同上，另一份 SVG 源）
        │
        ├─ scripts/scada-symbols/build-seed-migrations.mjs   → 按 SEED_BATCHES 生成八份迁移（不手改）
        │        ├─ db/migration/…/V20261117_010000__seed_industrial_symbols.sql        （PostgreSQL 批 1）
        │        ├─ db/migration-sqlite/…/V20261117_010000__seed_industrial_symbols.sql （SQLite 批 1）
        │        ├─ db/migration/…/V20261118_010000__seed_industrial_symbols_batch2.sql        （PostgreSQL 批 2）
        │        ├─ db/migration-sqlite/…/V20261118_010000__seed_industrial_symbols_batch2.sql （SQLite 批 2）
        │        ├─ db/migration/…/V20261118_020000__seed_industrial_symbols_batch3.sql        （PostgreSQL 批 3）
        │        ├─ db/migration-sqlite/…/V20261118_020000__seed_industrial_symbols_batch3.sql （SQLite 批 3）
        │        ├─ db/migration/…/V20261119_010000__seed_industrial_symbols_batch4.sql        （PostgreSQL 批 4）
        │        └─ db/migration-sqlite/…/V20261119_010000__seed_industrial_symbols_batch4.sql （SQLite 批 4）
        │
        └─ 单测与验收 Probe 直接读它（不经过数据库，本地可跑）

批 2 / 批 3 / 批 4 的形状链路（与批 1 不同：先写 SVG，再编译成 parts；N = 2、3、4）：
fixtures/src/batch<N>/<group>.json（6 组 SVG 源，人/模型写的标准 SVG）
        │  scripts/scada-symbols/compile-symbol-sources.mjs --batch N --all
        ├─ fixtures/src/batch<N>/<group>.compiled.json（parts 定义）
        └─ artifacts/symbols-batch<N>/<group>.png（Chrome 画的 4 列联系表，像素验收证据）
                 │  scripts/scada-symbols/merge-symbol-batch.mjs --batch N（按 batch<N>-plan.json 顺序）
                 ▼
        fixtures/industrial-symbols-batch<N>.json
                 │
                 ▼
        iot_scada_asset (kind='SYMBOL', tenant_id=0)
                 │
                 ▼  GET /iot/scada-asset/symbols
        宿主按 catalog 注入 → industrialSymbolsPlugin(symbols) → 画布渲染
```

关键约束：**`catalog` 默认值是 `[]`**。漏注入时引用图元的场景报 `unknownSymbol`，
不会悄悄换一套内置图元画出来——静默回退是「图元到底来自哪里」这个问题的根源。

## 涉及的文件

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 事实源（批 1） | `packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json` | 254 条图元定义（开发时唯一要改的文件） |
| 事实源（批 2 / 批 3 / 批 4） | `.../fixtures/industrial-symbols-batch{2,3,4}.json` | 各 108 条，由 6 组 SVG 源编译合并生成，**不手改** |
| SVG 源（批 2 / 批 3 / 批 4） | `.../fixtures/src/batch{2,3,4}/<group>.json` + `README.md` | 每批 6 组 × 18 条标准 SVG（`machines`/`vessels`/`valves`/`pipes`/`instruments`/`treatment`），画法与硬约束见同目录 README |
| 编译与像素验收 | `scripts/scada-symbols/compile-symbol-sources.mjs` | SVG → parts + Chrome 联系表；`--batch N`（显式传 2/3/4）/ `--all` / `--group <组>` / `--calibrate` |
| 合并 | `scripts/scada-symbols/merge-symbol-batch.mjs` | 6 组编译产物按 `batch<N>-plan.json` 顺序合并；校验条数、code 唯一、设备族规则；旧的 `merge-symbol-batch2.mjs` 仅作历史保留 只是薄壳 |
| 夹具复核 | `scripts/scada-symbols/audit-batch-fixture.mjs` | 清单顺序 / 名称 / 生产校验器逐条 / 与批 1 撞码；两层判据（夹具层永远跑，证据层见 `artifacts/`） |
| 画布装配 | `scripts/scada-symbols/audit-batch-canvas-export.mjs` | 放置 → 逐端口连线 → 导出 SVG → Chrome 按 bbox 区域采样；含三条负样本 |
| 生成器 | `scripts/scada-symbols/build-seed-migrations.mjs` | 夹具 → PG + SQLite 迁移（按 `SEED_BATCHES` 遍历）；`--check` 判过期，`--batch 1\|2\|3\|4` 限定单批 |
| 批次表 | `scripts/scada-symbols/seed-format.mjs` 的 `SEED_BATCHES` | 加一批只改这里（夹具路径 / 迁移名 / 身份起点 / 临时表名） |
| 格式约定 | `scripts/scada-symbols/seed-format.mjs` | `contentOf` / `digestOf` / `loadRows`，生成期与校验期共用 |
| 静态复算 | `scripts/scada-symbols/check-seed-migrations.mjs` | 不连库，逐条比对 SQL 字面量与夹具复算值 |
| 执行复算 | `scripts/scada-symbols/verify-seed-sqlite.mjs` | `node:sqlite` 内存库真跑一遍，验幂等与摘要 |
| 协议 | `packages/common/canvas-kernel/src/catalog/catalog.mjs` | 只剩常量、校验、查找；**不含几何** |
| 插件工厂 | `packages/common/canvas-kernel/src/plugin/industrial-symbols.mjs` | `industrialSymbolsPlugin(symbols)`，空数组返回 `undefined` |
| 后端读 | `lib/biz/iot/iot-scada/.../ScadaAssetStore.kt` | `symbols()` 读全部、`symbolAssets(codes)` 按引用补齐 |
| 后端写 | 同上 + `ScadaAssetValidation.kt` | `requireWritableSymbolCode`：非 `custom_` 前缀只读 |
| 发布快照 | `.../ScadaPageStore.kt` | `enrichRelease()` 补齐旧快照缺的内置图元，不改写已存 payload |

## 验收命令

**本机（只编辑 / 只读 / 静态核对，任何一条都不连数据库、不装依赖）**：

```bash
# 批 2 / 批 3 / 批 4 各跑一遍（`--batch` 显式写出来，避免误解成「另一套用例」）
for B in 2 3 4; do
  node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch $B --check   # EXIT 0：该批已合并且不过期
  node studio/scripts/scada-symbols/audit-batch-fixture.mjs --batch $B           # EXIT 0：顺序/名称/校验器/code 唯一；证据层见下
  node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch $B    # EXIT 0：放置/端口/连线/导出 SVG/Chrome 区域采样
done
node studio/scripts/scada-symbols/build-seed-migrations.mjs --check   # EXIT 0：八份迁移与四批夹具同源
node studio/scripts/scada-symbols/check-seed-migrations.mjs          # EXIT 0：字面量可独立复算（四批 578 条）
node studio/scripts/scada-symbols/verify-seed-sqlite.mjs             # EXIT 0：内存 SQLite 四批共存 + 幂等

# 形状（需要本机 Chrome；`--calibrate` 可重标像素阈值）
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 4 --all  # 6 组 108 条 EXIT 0
node --test studio/packages/common/canvas-kernel/src/catalog/catalog.test.mjs   # 13/13
cd ui && ./node_modules/.bin/vue-tsc --noEmit -p tsconfig.symbol-composition.json   # EXIT 0：改到的三处组件类型
cd ui && ./node_modules/.bin/vitest run --config vitest.catalog.config.ts           # 40/40
node docs/tools/check-feature-docs.mjs                               # EXIT 0：本文件的结构门禁

# 与 ui 的 `npm test` 同一组 glob（只是把 vitest 换成 node:test 的 .mjs 直跑，仍不构建）
cd ui && node scripts/scada/run-tests.mjs 'test/**/*.test.mjs' \
  '../studio/packages/common/ui-kit/src/**/*.test.mjs' \
  '../studio/packages/common/column-browser/src/**/*.test.mjs' \
  '../studio/packages/common/icon-rail/src/**/*.test.mjs' \
  '../studio/packages/common/config-center/src/**/*.test.mjs' \
  '../studio/packages/common/feature-login/src/**/*.test.mjs' \
  '../studio/packages/system/system-user/src/**/*.test.mjs' \
  '../studio/packages/biz/scada-*/src/**/*.test.mjs'                   # 592/592
```

> `audit-batch-fixture.mjs` 分两层判据：**夹具层**（清单顺序 / 名称 / 生产校验器 / 与批 1 不撞 code）
> 永远跑，干净检出也必须 EXIT 0；**证据层**（6 张联系表、`compile-report.json`、`api-parity-*.json`、
> `live-workshop-cards.json`、Kotlin 日志）只在 `artifacts/symbols-batch<N>/` 存在时判。那些是运行产物、
> 不入库（`*.log` 被 `.gitignore` 忽略），干净检出会输出 `"evidenceType": "skipped"` —— 那是「没验」，
> 不是「验过」，也不该判红。目录存在但缺文件才是真问题：`"evidenceType": "missing"` + 逐条列出缺哪份。
> 证据路径按批次解析（`artifacts/symbols-${BATCH}/`），拿批 2 的总账去比批 3 的夹具会报假红 ——
> 本会话真踩过一次（`983 ≠ 979`）。

**182（构建机，本机不跑；未跑即不得声称通过）**：

```bash
cd studio && ./kotlin test -m iot-scada      # 含 IndustrialSymbolSeedMigrationTest 五例
cd ui && npm ci && npm test && npm run test:catalog && npm run typecheck && npm run lint && npm run build
cd ui && node scripts/verify-page-catalog.mjs        # 274 条（目录 8 / 页面 46 / 按钮 220）
# 两条浏览器套件都要 playwright-core + 真实 Chromium：
cd ui && LANG=C.UTF-8 LC_ALL=C.UTF-8 PLAYWRIGHT_MODULE=playwright-core \
  CHROMIUM_PATH=/usr/bin/chromium node scripts/verify-symbol-library.mjs    # 7/7
cd ui && LANG=C.UTF-8 LC_ALL=C.UTF-8 CHROME_EXECUTABLE=/usr/bin/chromium \
  node scripts/verify-global-symbols.mjs                                    # 9/9
```

图元与画布装配可在**本机只读复跑**：`node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch N`
（需 Chrome，`CHROME_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`）。

182 上跑这两条套件前必须先让源码与当前提交一致（`/root/wt-scada` 的 `node_modules` 可复用，不要 `npm ci`、不要 `--delete`）：

```bash
rsync -a -e 'ssh -p 50022' --exclude node_modules --exclude build --exclude .git --exclude artifacts \
  ./ui ./studio ./docs ./libs.versions.toml ./project.yaml ./scripts root@61.163.60.12:/root/wt-scada/
```

两个坑：①`studio/node_modules` 需可见 `crypto-js`（pnpm 不提升，缺了 Vite 解析 `ui-kit/account/captcha.mjs` 失败、页面 30s 超时）；
②Vite 冷启动预打包 monaco 会重载页面并丢 `window.__probe`，首跑红属缓存未热，热后重跑即过。

预期口径：`npm test` 应为 **592/592**、`test:catalog` 40/40（这两项本机已按同一组测试跑过）。数字对不上就是有回归，
不要拿「本机绿过」抵账——本机跑的就是上面那条同一组 glob 的命令，不是另一套用例。

后端五个用例覆盖：各批种子身份与字节可复算（逐批按 id 区间断言）、四批共存且身份区间不重叠、
重复执行幂等、已有同 code 时保留原图元、内置图元拒绝改写/归档且不进工程包。

## 验收状态（截至 2026-11-18）

> **证据目录不入库**：下表引用的 `artifacts/symbols-batch{2,3}/`（联系表、`compile-report.json`、
> `api-parity-*.json`、`live-workshop-cards.json`、Kotlin 日志、工坊截图）都是运行产物，留在工作区/182 上，
> 不提交到仓库（与 `artifacts/runtime-crud/` 的处理一致）。它们随时可按上面的验收命令重跑复现；
> 上表记录的是**当次实跑的命令、环境与结论**，不是这些文件的内容本身。

| 项 | 状态 |
| --- | --- |
| PostgreSQL 种子执行（等价 schema，批 1+2） | **已实测通过（2026-11-17，182 一次性 `postgres:15-alpine` 15.19，与生产同版本）**。按生产三张表的真实 DDL（`iot_scada_asset` / `iot_scada_asset_change` / `iot_node` + `iot_register_scada_asset_node()` 触发器）建库后顺序执行两个 `DO` 块：362 资产 / 362 CREATE 历史 / 362 图元节点；重跑两轮仍是 362/362/362；批 1 = 254 条落在 `…001…507`、批 2 = 108 条落在 `…1001…1215`；`count(distinct code)=362`；231 条带设备族；六分类 `instruments 66 / machines 52 / pipes 62 / treatment 82 / valves 56 / vessels 44`；**全量 362 条 `digest` 都能由 `content_snapshot` 原文复算**，`content_bytes = octet_length(...)` 全对，历史 id = 资产 id + 1 全对。临时容器与临时文件已销毁。批 3 没有再单独建等价库：它的同源证据是内存 SQLite 全跑（见下条）与生产库真执行 |
| **生产库落地 · 批 2（182 `water_treatment`）** | **2026-11-18 已应用并验收**。`V20261118_010000` 的 `DO` 块在 `--single-transaction -v ON_ERROR_STOP=1` 下执行（`DO`，4.8s）；`SYMBOL and deleted=0` 从 **269 → 377**（内置 254+108=362、`custom_*` 15）；`id` 落在 `681511170000001001…1215` 的资产 / CREATE 历史 / 图元节点各 **108**；六分类各 18；`count(distinct code)=377`；108 条 `parts` 合计 983；108 条 `digest` 与 `octet_length(content_snapshot)` 逐条复算全对、`content = content_snapshot::jsonb` 全对、历史 id = 资产 id + 1 全对；72 条带设备族；`fill`/`stroke` 越界 token **0** 处；`code` 命名越界 **0** 条。重跑第二轮仍是 377 / 768 / 655（幂等；655 是当轮 `iot_node` 快照，2026-11-18 复核为 736，增量来自其它页面操作）。另有独立一轮「接口内容 ↔ 夹具」复验：108 条 `content` 去掉 `code`/`name` 后与夹具做键序无关深比较 **diff=0 / missing=0**，`name` 也逐条相同。改前备份 `182:/root/backups/wt-symbols-batch2-20261117/{iot_scada_asset,iot_scada_asset_change,iot_node_scada_asset}.csv` |
| **生产库落地 · 批 3（182 `water_treatment`）** | **2026-11-18 已应用并验收**。终版 `V20261118_020000__seed_industrial_symbols_batch3.sql`（PG md5 `6bcf0294df63fce675176dc2b4bdef29`，SQLite md5 `13077fb70df6426e4bb51409ea360c98`，137927 / 137464 B）以 `--single-transaction -v ON_ERROR_STOP=1` 直执 `DO` 块。`SYMBOL and deleted=0` **377 → 485**（内置 470 = 254+108+108、`custom_*` 15），`count(distinct code)=485`；`id` 落在 `681511170000002001…2215` 的资产 / CREATE 历史各 **108**（历史 id = 资产 id + 1），`iot_node` 的 `kind='SCADA_SYMBOL'` 图元节点 **108** 条、`archived=0`（旧文档写的 `SCADA_API` 是错的）；六分类各 18；108 条 `parts` 合计 **973**；带 `equipmentType` **72** 条；`content = content_snapshot::jsonb` / `content_bytes = octet_length(...)` / `digest = SHA-256 前 16 位` 三项 **108 / 108 / 108**；重跑 `DO` 块仍是 485 / 876 历史 / 844 节点，**幂等零变化**。因几何在合并后被重画过一轮，落库前做过一次重装：同一事务内先 `DELETE iot_scada_asset_change` / `iot_scada_asset` 的该 id 区间再跑终版 `DO` 块。改前备份 `182:/root/backups/wt-symbols-batch3-20261118/{iot_scada_asset.csv 18M, iot_scada_asset_change.csv 25M, iot_node.csv 70K, batch3.sql（旧版 8749dbb5…）, batch3-v2.sql（终版 6bcf0294…）}` |
| **生产库落地 · 批 4（182 `water_treatment`）** | **2026-11-18 已应用并验收**。`V20261119_010000__seed_industrial_symbols_batch4.sql`（PG md5 `3218ce45432399fdf2246ea0ac20ba14` / 149836 B，SQLite md5 `d2300345fde70d27ee46df8a7cf0df00` / 149373 B，Flyway checksum `-836392704`）以 `--single-transaction -v ON_ERROR_STOP=1` 直执 `DO` 块（0.5s）。`SYMBOL and deleted=0` **485 → 593**（内置 578 = 254+108+108+108、`custom_*` 15），`count(distinct code)=593`（无重码）；`id` 落在 `681511170000003001…3215` 的资产 / CREATE 历史各 **108**（历史 id = 资产 id + 1），`iot_node` 的 `kind='SCADA_SYMBOL'` 图元节点 **108** 条、`archived=false`；六分类各 18；108 条 `parts` 合计 **1121**；带 `equipmentType` **72** 条；`content = content_snapshot::jsonb` / `content_bytes = octet_length(...)` / `digest = SHA-256 前 16 位` 三项 **108 / 108 / 108**；重跑 `DO` 块后仍是 593 / 610 SYMBOL 历史 / 871 节点，**幂等零变化**。改前备份 `182:/root/backups/wt-symbols-batch4-20261118/{iot_scada_asset.csv 18M, iot_scada_asset_change.csv 25M, iot_node_scada_asset.csv 75K, batch4.sql（3218ce45…）}` |
| 生产库内容与夹具一致性（批 2 / 批 3 / 批 4） | **逐条比对通过**：把接口返回的该批 108 条 `content` 与 `industrial-symbols-batch{2,3,4}.json` 做键序无关的深比较，**diff=0 / missing=0**，`name` 也逐条相同。批 3 证据 `artifacts/symbols-batch3/api-parity-20261118.json`（`apiTotal=485`、`apiDistinctCode=485`、`verdict: PASS`）；批 4 证据 `artifacts/symbols-batch4/api-parity-20261118.json`（`fixture=108`、`apiTotal=593`、`apiDistinctCode=593`、`batch4FromApi=108`、`contentDiff=0`、`nameDiff=0`、`verdict: PASS`） |
| **浏览器（公网生产）** | **已跑（2026-11-18）**：`https://water-treatment.lyokm.cn/admin/#/scada/symbols` 超管登录后页面显示 **「共 485 个全局图元」**（批 2 时是 377），DOM 卡片 **485** 张、批 3 的 108 条全部在列（0 mismatch）；分类分布 `项目图库 13 / pipes 80 / instruments 84 / vessels 62 / treatment 100 / valves 74 / machines 70 / custom 1 / 页面 1`，内置 470 = 批 1 254 + 批 2 108 + 批 3 108 与库内完全一致。第二批的 45 度弯头、90 度弯头、COD 在线仪、EDI 装置、MBR 膜箱、MVR 蒸发器、ORP 计、SBR 序批池、TOC 分析仪、Y 型过滤器，第三批的鹅颈通气帽、耙式流量计、齿轮传动闸阀、集水坑、锥形底、雷达液位变送器等均正确渲染成图；`noSvg` 只有 10 个 `custom_*`/HTML 图元（预期）。证据：`artifacts/symbols-batch3/live-workshop{,-top,-mid,-bottom}.png` + `live-workshop-cards.json`（`{total, byCategory, items}`） |
| `check-seed-migrations.mjs` / `verify-seed-sqlite.mjs`（四批） | **本机已跑 2026-11-18：EXIT 0**。`check` → 「8 份迁移的图元内容、摘要、字节数与身份均与夹具一致，幂等守卫齐全」（批 1 254 / 批 2 108 / 批 3 108 / 批 4 108）；`verify-seed-sqlite` → `node:sqlite` 内存库真跑四批 **578 条 + 重跑幂等** 通过 |
| **浏览器（公网生产）· 批 4** | **已跑（2026-11-18）**：`https://water-treatment.lyokm.cn/admin/#/scada/symbols` 超管会话注入后页面显示 **「共 593 个全局图元」**、DOM 卡片 **593** 张、`pageerror`/`console.error` 均 0；批 4 的 108 条**全部在列**（0 missing），`name` 与 `category` 逐条相同（0 mismatch）；分类计数 `pipes 98 / instruments 102 / vessels 80 / treatment 118 / valves 92 / machines 88`，相对批 3 恰好各 +18；`noSvg` 仍是 10 个 `custom_*`/HTML 图元（预期），`emptyPreview` 为 0。证据 `artifacts/symbols-batch4/{live-workshop-top,live-workshop-mid,live-workshop-bottom,live-workshop}.png` + `live-workshop-cards.json` + `live-batch4-coverage.json`。**入口（2026-11-18 已修）**：`raw.lyokm.cn` → `114.132.95.38` 是华为云 `aio-tunnel-relay`（`aio-tunnel/relay.json`），其公网 443 `DNAT → 10.144.144.1:443`，**A 记录本身不是缺陷**；故障是 182 同时跑 `et-edge`(`10.144.144.1`/`tun0`) 与 `et-pub`(`10.144.144.198`/`tun1`)，两个同 `proto kernel` 的 `10.144.144.0/24` 让中继 `10.144.144.20` 被 `tun1` 抢走，回程与去程不同隧道 → 握手中断。已用 `mesh-relay-route.{service,timer}` 把 `10.144.144.20/32` 钉回 `tun0`（每 60s 复验、幂等）；复验：Mac **不加任何 `--resolve`/`--host-resolver-rules`** 直开公网域名得 200，593 卡片全渲染 |
| **Kotlin 单测五例** | **已跑通（2026-11-18，182）**：把 Amper 需要的目录（`kotlin` / `project.yaml` / `libs.versions.toml` / `build-config` / `lib`）同步到独立检出 `/root/wt-kotlin`，不动任何既有检出；`LANG=C.UTF-8 LC_ALL=C.UTF-8 JAVA_TOOL_OPTIONS='-Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8' ./kotlin test -m iot-scada` → **176/176 通过、0 失败**（31 容器，178 found / 2 skipped）。`IndustrialSymbolSeedMigrationTest` 五例全绿：各批身份与字节可复算、**四批**共存且身份区间不重叠、重复执行幂等、同 code 保留原图元、内置图元拒绝改写/归档且不进工程包。证据：`artifacts/symbols-batch3/kotlin-test-iot-scada-20261118.log`（批 3 轮，Flyway 真跑 `20261118.010000` + 汇总 176/176）与 **`artifacts/symbols-batch4/kotlin-test-iot-scada-20261118.log`**（批 4 轮，`batches` 已含 `batch4`/`idBase 681511170000003001`/`108`/`72`，Flyway 真跑 `20261119.010000 - seed industrial symbols batch4`，同样 **176/176**）。**原先唯一挂着的 `@implemented-unverified` 已清零** |
| 后端制品重新构建 / Flyway 记账 | **批 2、批 3 均已自愈，只剩批 4 缺行**（2026-11-18 复核，`flyway_schema_history` 实测 rank 424 `20261118.010000` / `checksum=-69986541` / `execution_time=577` ms / `installed_on=2026-11-17 18:55:29`，rank 425 `20261118.020000` / `checksum=831902954` / `execution_time=209` ms / `installed_on=2026-11-17 20:27:09`，两行 `success=t`，与本机按 Flyway 算法逐行复算的 checksum 一致）。批 2 / 批 3 的 SQL 在容器重启（`water-treatment`，`State.StartedAt 2026-11-17T19:12:04Z` → 本地 03:12）后由 Flyway 当 pending 重跑了一遍幂等 `DO`，库内零变化即写入 history——**两批都早已不需要 `repair`**，此前文档写的「批 3 仍缺行」是过期结论。**批 4**：`V20261119_010000` 是 2026-11-18 用 psql 直执落库的，成品 jar（`application.jar`，2026-11-17 20:37 构建）里没有这条迁移，因此**仍无 history 行**（按同一算法对 `V20261119_010000__seed_industrial_symbols_batch4.sql`（149836 B）复算的 checksum 为 `-836392704`；SQLite 版 149373 B 为 `-807259790`，两者各自独立记账）；下次后端发布（TeamCity 恢复后）会重跑幂等 `DO`、零变化并自动补记，**若届时被 validate 拦停，用 `flyway repair` 语义补行，不要删数据。** |
| 前端单测 `npm test`（全量 glob） | **本机已跑 2026-11-17：592/592**（与 `npm test` 同一组 glob，`.mjs` 直跑不构建）；批 3 未新增前端用例，同组 glob 结论不变 |
| `canvas-kernel/src/catalog/catalog.test.mjs` | **本机已跑：13/13**（批 4 后复跑仍 13/13） |
| `vue-tsc -p tsconfig.symbol-composition.json` | **本机已跑 2026-11-17：EXIT 0**（首跑抓出 3 条真实回归并已修） |
| `test:catalog`（40 条） | **本机已跑 2026-11-17：40/40** |
| `verify:page-catalog` | **已在 182 跑通（2026-11-18）**：真实工作树 **274** 条（目录 8 / 页面 46 / 按钮 220），诊断 29 条（`el-button` 无静态文案的既有提示），`✓ 页面目录验收通过`。条数从 211 变 274 来自其它后台工作新增的页面，与本规格无关 |
| `npm run typecheck`（主 `tsconfig.json`） | **本机未通过，与本改动无关**：`ui/src/main.ts` 两处 `TS2307`（`@zjarlin/scada-host/*` 无软链，`main.ts` 本次未改动）；`tsconfig.pages.json` 与 `tsconfig.html-in-canvas.json` 均 EXIT 0 |
| 批 2 / 批 3 / 批 4 的形状（像素） | **本机已看**：三批各 6 张联系表逐格可辨认、可区分，判据（着色区间、长短边比例、贴边、部件数）脚本自证；批 2 / 批 3 另有生产页面二次确认（见上表浏览器行）。批 4 联系表参数：着色 16.3%–59.1%（`silent-check-valve` / `chemical-precipitation-basin`）、部件 6–14，18 格两两不同（vessels 按「立式 / 卧式 / 锥底 / 三腔 / 拱顶 / 棱锥斗 / 树脂层」区分，instruments 按仪表本体 + 一次元件 + 信号牌区分） |
| 放置/连线/导出 SVG（批 2） | **已跑（2026-11-18 本机）**：`audit-batch-canvas-export.mjs --batch 2` 走生产导出引擎（`scada-kernel/src/graphics/scene-core.mjs`），不另写几何。108 条单图导出全合法（`data-scada-id` 合计 = 983 个部件：969 path + 14 text）；108 条同进 1500×1800 场景过 `validateScene` 且**无坐标被夹取**；76 条带 in/out 的图元连成 19 条链 / 57 条连线，导出 **803** 个唯一 id；**239 个声明端口逐个求锚点，239 可解析 / 0 失败**；三条负样本（坏端口名 / 自连 / 未知图元）均被拒；真实 Chrome 按每图元 bbox 区域采样，76 条全部着色（覆盖率最小 0.132、中位 0.327）。产物 `artifacts/symbols-batch2/canvas-export-20261118.json` + `canvas-pipeline.png` |
| 放置/连线/导出 SVG（批 3） | **已跑（2026-11-18 本机，`--batch 3`）**：108 条单图导出全合法（`bytesMin 946` / `bytesMax 2573`，合计 955 path + 18 text = **973** 个部件）；108 条同进 1500×1800 场景过 `validateScene` 且无坐标被夹取；92 条带 in/out 的图元连成 **23 条链 / 69 条连线**，导出 **984** 个唯一 id（163632 B）；**272 个声明端口全部可解析、0 失败**（16 条图元没有 in/out，属设计）；三条负样本均被拒；真实 Chrome 按 bbox 区域采样，92 条全部着色（覆盖率最小 0.165、中位 0.413）。产物 `artifacts/symbols-batch3/{canvas-export-20261117.json, canvas-pipeline.png}`（1440×4570） |
| 放置/连线/导出 SVG（批 4） | **已跑（2026-11-18 本机，`--batch 4`，本轮重跑取新鲜证据）**：`CHROME_PATH=… node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch 4` → `verdict PASS / problems []`。108 条单图导出全合法（`bytesMin 1062` / `bytesMax 5565`，合计 1101 path + 20 text = **1121** 个部件，与库内 `parts` 合计一致）；108 条同进 `1500x1800` 场景过 `validateScene` 且无坐标被夹取；**242 个声明端口全部可解析、0 失败**（15 条图元无 in/out，属设计）；93 条可连接图元连成 **24 条链 / 69 条连线**，导出 **184867 B / 1114 个唯一 `data-scada-id`**；三条负样本（坏端口名 / 自连 / 未知图元）均被拒；真实 Chrome 按每图元 bbox 区域采样，93 条全部着色（覆盖率最小 0.166、中位 0.391）。产物 `artifacts/symbols-batch4/{canvas-export-20261117.json, canvas-pipeline.png}`（1440×4760） |
| 全库几何 QA（四批 578 条，2026-11-18 本轮新增） | **本机已跑，`verdict PASS`**。①`validateSymbolDefinition` 逐条过生产校验器：578/578 合法、0 撞 code、0 名称缺失；②浏览器 `getBBox()` 实测墨迹包围盒：**0 条出画布**（容差 1.5px，含 `text` 部件按生产口径 `text-anchor="middle"` + `sans-serif` 排版）、0 条空白、0 条覆盖率 < 5%；③**0 组重复几何**（把每条图元的 `d` 集合排序后做全库指纹比对，防复制粘贴串图）；④色标越界 **0**（只允许 `none/body/outline/muted/accent/accentDim/warm`）；⑤端口坐标 100% 落在自身 `width×height` 内。证据 `artifacts/symbols-batch4/qa-all-batches-20261118.json` + `qa-bbox-all-batches-20261118.json`。既有的 `gate-valve`（3 部件）等 18 条属批 1 刻意的简化制图惯例（阀门用符号化简笔、仪表用圆圈 + 位号），不是缺陷 |
| 图元工坊浏览器套件（`test:symbol-library:browser` / `test:global-symbols:browser`） | **已在 182 跑通（2026-11-18，当前源码）**：`verify-symbol-library.mjs` 七条全 PASS、`verify-global-symbols.mjs` 九条全 PASS。修掉两处用例与产品脱节：①编辑器元数据从 3 个输入变成 5 个（新增宽/高）；②夹具仍打旧端点 `/iot/scada-asset/resource`，而产品早已改走 `/iot/scada-asset/symbols*`（整租户端点会连画面与变量一起覆盖）；标题也从「新建项目图元」改为「新建全局图元」。证据 `artifacts/symbols-batch3/browser/{symlib,globalsym,pagecat}-20261118.log` |
| Flyway 记账 | 见上表「后端制品重新构建 / Flyway 记账」：`20261118.010000`（rank 424，`checksum=-69986541`）与 `20261118.020000`（rank 425，`checksum=831902954`）**都已在 `flyway_schema_history` 里**；`20261119.010000`（批 4）是 psql 直执落库的，jar 里还没有这条迁移，**仍缺行**，下次后端发布时 Flyway 会重跑幂等 `DO`（零变化）并自动补记（按同一算法复算的 checksum 为 `-836392704`） |

## 明确不做

- **不动 `scada-3d` 的 `SYMBOL_EQUIPMENT_TYPES`**：3D 设备族是转换规则，仍留在 `bridge.mjs`，不进数据库。
- **不做图元的运行时热改**：改几何仍走迁移（新版本迁移 + 生成器），不在线上直接 UPDATE 资产。
- **不把内置图元做成可写**：非 `custom_` 前缀一律只读，要改就复制成项目图元。
- **不在工程包里搬内置图元**：导出过滤、导入拒绝，避免 520 KB 几何在包间复制。
- **不改已应用的迁移**：`V20261117_010000` / `V20261118_010000` / `V20261118_020000` 一旦应用就不可回改，
  新增图元要新开版本（批 2 = `V20261118_010000`、批 3 = `V20261118_020000`，批 4 顺延）。
- **不手改合并产物**：`industrial-symbols-batch{2,3}.json` 由 6 组 SVG 源编译合并生成；要改形状改
  `fixtures/src/batch<N>/<group>.json` 再跑 `compile-symbol-sources.mjs --batch N` + `merge-symbol-batch.mjs --batch N`。
- **不重排 `batch<N>-plan.json`**：清单顺序即资产 id 顺序，重排会让已发布的图元引用指向另一条图元。
- **不照第三方素材库复刻**：图元只按公开工程制图惯例自绘。`tool.savehmi.com` 一类模板站的
  `robots.txt` 全站 Disallow + `noai/noimageai` + `tdm-reservation: 1` + 服务条款禁止截图复制与 AI 还原，
  一律不访问、不截图、不复用；需要新图元就在 `fixtures/src/batch<N>/` 里按硬约束写 SVG。

规格见 [`industrial-symbol-catalog.feature`](./industrial-symbol-catalog.feature)。
