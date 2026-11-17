# 工业图元目录存数据库（定义是数据，不是代码）

**状态：2026-11-18 已实现并已在 182 生产库落地（第一批 254 条 + 第二批 108 条 = 377 条 SYMBOL / 362 条内置）。**
本机静态验收全绿（`npm test` 同组 glob 592/592、`test:catalog` 40/40、`vue-tsc -p tsconfig.symbol-composition.json` EXIT 0、六条符号脚本全绿）；
PG 侧既有等价 schema 实测，也有**生产库真执行**（108 条资产 / 108 条 CREATE 历史 / 108 个图元节点，重跑幂等，digest 全量可复算）；
浏览器侧在公网 `https://water-treatment.lyokm.cn/admin/#/scada/symbols` 实测「共 377 个全局图元」且第二批逐条渲染。
182 侧同日补齐：`./kotlin test -m iot-scada` **176/176 通过**（含本主题五例），故规格标签从 `@implemented-unverified` 改为 `@verified`。
原先挂着的三项也已补齐（2026-11-18）：画布放置/连线/导出 SVG 由 `audit-batch2-canvas-export.mjs` 走生产导出引擎验通
（239 个端口全部可解析、57 条连线、803 个唯一 `data-scada-id`、Chrome 区域采样 76/76 着色）；
`test:symbol-library:browser`（7/7）与 `test:global-symbols:browser`（9/9）在 182 用当前源码全 PASS；
`verify:page-catalog` 同轮在 182 跑通（真实工作树 274 条）。详见文末验收状态表。
迁移与前端产物**未 commit**。

范围：把 362 条工业图元（第一批 254 条：`machines` 34 / `valves` 38 / `vessels` 26 / `treatment` 64 /
`instruments` 48 / `pipes` 44；第二批 108 条：六分类各 18）从 `studio/packages/common/canvas-kernel/src/catalog/catalog.mjs`
的硬编码字面量，迁成 `iot_scada_asset` 里 `kind='SYMBOL'`、`tenant_id=0` 的全局资产：
几何由 PostgreSQL 与 SQLite 各**两批项目内迁移脚本**交付，前端与画布内核只按 `code` 引用。

负责人：`@owner-canvas`（画布内核协议、前端注入、种子夹具与生成器）与后端 `iot-scada` 共同维护。

## 为什么必须落库

图元是**内容**，不是**行为**：362 条几何合计约 397 KB 字面量（284142 + 122418 字节原文），只有数据没有分支。写在 `.mjs` 里有四个具体代价：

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
        │
        ├─ scripts/scada-symbols/build-seed-migrations.mjs   → 按批生成四份迁移（不手改）
        │        ├─ db/migration/…/V20261117_010000__seed_industrial_symbols.sql        （PostgreSQL 批 1）
        │        ├─ db/migration-sqlite/…/V20261117_010000__seed_industrial_symbols.sql （SQLite 批 1）
        │        ├─ db/migration/…/V20261118_010000__seed_industrial_symbols_batch2.sql        （PostgreSQL 批 2）
        │        └─ db/migration-sqlite/…/V20261118_010000__seed_industrial_symbols_batch2.sql （SQLite 批 2）
        │
        └─ 单测与验收 Probe 直接读它（不经过数据库，本地可跑）

第二批的形状链路（与第一批不同：先写 SVG，再编译成 parts）：
fixtures/src/batch2/<group>.json（6 组 SVG 源，人/模型写的标准 SVG）
        │  scripts/scada-symbols/compile-symbol-sources.mjs --all
        ├─ fixtures/src/batch2/<group>.compiled.json（parts 定义）
        └─ artifacts/symbols-batch2/<group>.png（Chrome 画的 4 列联系表，像素验收证据）
                 │  scripts/scada-symbols/merge-symbol-batch2.mjs（按 batch2-plan.json 顺序）
                 ▼
        fixtures/industrial-symbols-batch2.json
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
| 事实源（批 2） | `packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols-batch2.json` | 108 条，由 6 组 SVG 源编译合并生成，**不手改** |
| SVG 源（批 2） | `.../fixtures/src/batch2/<group>.json` + `README.md` | 6 组 × 18 条标准 SVG（`machines`/`vessels`/`valves`/`pipes`/`instruments`/`treatment`），画法与硬约束见同目录 README |
| 编译与像素验收 | `scripts/scada-symbols/compile-symbol-sources.mjs` | SVG → parts + Chrome 联系表；`--all` / `--group <组>` / `--calibrate` |
| 合并 | `scripts/scada-symbols/merge-symbol-batch2.mjs` | 6 组编译产物按 `batch2-plan.json` 顺序合并；校验条数、code 唯一、设备族规则 |
| 生成器 | `scripts/scada-symbols/build-seed-migrations.mjs` | 夹具 → PG + SQLite 迁移（按批遍历）；`--check` 判过期，`--batch 1\|2` 限定单批 |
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
node studio/scripts/scada-symbols/merge-symbol-batch2.mjs --check     # EXIT 0：第二批 108 条已合并且不过期
node studio/scripts/scada-symbols/audit-batch2-fixture.mjs            # EXIT 0：顺序/名称/校验器/code 唯一；证据层见下
node studio/scripts/scada-symbols/audit-batch2-canvas-export.mjs    # EXIT 0：108 条放置/239 端口/57 连线/导出 SVG/Chrome 区域采样
node studio/scripts/scada-symbols/build-seed-migrations.mjs --check   # EXIT 0：四份迁移与两批夹具同源
node studio/scripts/scada-symbols/check-seed-migrations.mjs          # EXIT 0：字面量可独立复算
node studio/scripts/scada-symbols/verify-seed-sqlite.mjs             # EXIT 0：内存 SQLite 两批共存 + 幂等

# 第二批的形状（需要本机 Chrome；`--calibrate` 可重标像素阈值）
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node studio/scripts/scada-symbols/compile-symbol-sources.mjs --all  # 6 组 108 条 EXIT 0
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

> `audit-batch2-fixture.mjs` 分两层判据：**夹具层**（清单顺序 / 名称 / 生产校验器 / 与批 1 不撞 code）
> 永远跑，干净检出也必须 EXIT 0；**证据层**（6 张联系表、`compile-report.json`、`api-parity-*.json`、
> Kotlin 日志）只在 `artifacts/symbols-batch2/` 存在时判。那些是运行产物、不入库（`*.log` 被 `.gitignore`
> 忽略），干净检出会输出 `"evidenceType": "skipped"` —— 那是「没验」，不是「验过」，也不该判红。
> 目录存在但缺文件才是真问题：`"evidenceType": "missing"` + 逐条列出缺哪份。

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

图元与画布装配一条可在**本机只读复跑**：`node studio/scripts/scada-symbols/audit-batch2-canvas-export.mjs`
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

后端五个用例覆盖：各批种子身份与字节可复算（逐批按 id 区间断言）、两批共存且身份区间不重叠、
重复执行幂等、已有同 code 时保留原图元、内置图元拒绝改写/归档且不进工程包。

## 验收状态（截至 2026-11-18）

> **证据目录不入库**：下表引用的 `artifacts/symbols-batch2/`（联系表、`compile-report.json`、
> `api-parity-*.json`、Kotlin 日志、工坊截图）都是运行产物，留在工作区/182 上，不提交到仓库
> （与 `artifacts/runtime-crud/` 的处理一致）。它们随时可按上面的验收命令重跑复现；
> 上表记录的是**当次实跑的命令、环境与结论**，不是这些文件的内容本身。

| 项 | 状态 |
| --- | --- |
| PostgreSQL 种子执行（等价 schema） | **已实测通过（2026-11-17，182 一次性 `postgres:15-alpine` 15.19，与生产同版本）**。按生产三张表的真实 DDL（`iot_scada_asset` / `iot_scada_asset_change` / `iot_node` + `iot_register_scada_asset_node()` 触发器）建库后顺序执行两个 `DO` 块：362 资产 / 362 CREATE 历史 / 362 图元节点；重跑两轮仍是 362/362/362；批 1 = 254 条落在 `…001…507`、批 2 = 108 条落在 `…1001…1215`；`count(distinct code)=362`；231 条带设备族；六分类 `instruments 66 / machines 52 / pipes 62 / treatment 82 / valves 56 / vessels 44`；**全量 362 条 `digest` 都能由 `content_snapshot` 原文复算**，`content_bytes = octet_length(...)` 全对，历史 id = 资产 id + 1 全对。临时容器与临时文件已销毁 |
| **生产库落地（182 `water_treatment`）** | **2026-11-18 已应用并验收**。`V20261118_010000` 的 `DO` 块在 `--single-transaction -v ON_ERROR_STOP=1` 下执行（`DO`，4.8s）；`SYMBOL and deleted=0` 从 **269 → 377**（内置 254+108=362、`custom_*` 15）；`id` 落在 `681511170000001001…1215` 的资产 / CREATE 历史 / 图元节点各 **108**；六分类各 18；`count(distinct code)=377`；108 条 `parts` 合计 983；108 条 `digest` 与 `octet_length(content_snapshot)` 逐条复算全对、`content = content_snapshot::jsonb` 全对、历史 id = 资产 id + 1 全对；72 条带设备族；`fill`/`stroke` 越界 token **0** 处；`code` 命名越界 **0** 条。重跑第二轮仍是 377 / 768 / 655（幂等；655 是当轮 `iot_node` 快照，2026-11-18 复核为 736，增量来自其它页面操作）。另有独立一轮「接口内容 ↔ 夹具」复验：108 条 `content` 去掉 `code`/`name` 后与夹具做键序无关深比较 **diff=0 / missing=0**，`name` 也逐条相同。改前备份 `182:/root/backups/wt-symbols-batch2-20261117/{iot_scada_asset,iot_scada_asset_change,iot_node_scada_asset}.csv` |
| 生产库内容与夹具一致性 | **逐条比对通过**：把接口返回的 108 条 `content` 与 `industrial-symbols-batch2.json` 做键序无关的深比较，**diff=0 / missing=0** |
| **浏览器（公网生产）** | **已跑（2026-11-18）**：`https://water-treatment.lyokm.cn/admin/#/scada/symbols` 超管登录后页面显示 **「共 377 个全局图元」**，逐段滚动采集到 **362** 张内置图元卡片，分类分布 `pipes 62 / instruments 66 / treatment 82 / valves 56 / vessels 44 / machines 52`（与库内完全一致）；第二批的 45 度弯头、90 度弯头、COD 在线仪、EDI 装置、MBR 膜箱、MVR 蒸发器、ORP 计、SBR 序批池、TOC 分析仪、Y 型过滤器等均正确渲染成图。证据：`artifacts/symbols-batch2/live-workshop{,-top,-mid,-bottom}.png` + `live-workshop-cards.json` |
| **Kotlin 单测五例** | **已跑通（2026-11-18，182）**：把 Amper 需要的目录（`kotlin` / `project.yaml` / `libs.versions.toml` / `build-config` / `lib`）同步到独立检出 `/root/wt-kotlin`，不动任何既有检出；`LANG=C.UTF-8 LC_ALL=C.UTF-8 JAVA_TOOL_OPTIONS='-Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8' ./kotlin test -m iot-scada` → **176/176 通过、0 失败**（31 容器）。`IndustrialSymbolSeedMigrationTest` 五例全绿：各批身份与字节可复算、两批共存且身份区间不重叠、重复执行幂等、同 code 保留原图元、内置图元拒绝改写/归档且不进工程包。证据：`artifacts/symbols-batch2/kotlin-test-iot-scada-20261118.log`（五例逐条 + Flyway 真跑 `20261118.010000` + 汇总 176/176）。**原先唯一挂着的 `@implemented-unverified` 已清零** |
| 后端制品重新构建 / Flyway 记账 | **未做且不需要为了这 108 条做**：`V20261118_010000` 已手执落地，但 `flyway_schema_history` 里尚无该版本行。下次后端发布（TeamCity 恢复后）会因「已应用但history 无记录」而重新跑这段幂等 `DO`（实测重跑零变化），随后自动补记 history 行。**若届时发布因校验停下，用 `flyway repair` 语义补行，不要删数据。** |
| 前端单测 `npm test`（全量 glob） | **本机已跑 2026-11-17：592/592**（与 `npm test` 同一组 glob，`.mjs` 直跑不构建） |
| `canvas-kernel/src/catalog/catalog.test.mjs` | **本机已跑：13/13** |
| `vue-tsc -p tsconfig.symbol-composition.json` | **本机已跑 2026-11-17：EXIT 0**（首跑抓出 3 条真实回归并已修） |
| `test:catalog`（40 条） | **本机已跑 2026-11-17：40/40** |
| `verify:page-catalog` | **已在 182 跑通（2026-11-18）**：真实工作树 **274** 条（目录 8 / 页面 46 / 按钮 220），诊断 29 条（`el-button` 无静态文案的既有提示），`✓ 页面目录验收通过`。条数从 211 变 274 来自其它后台工作新增的页面，与本规格无关 |
| `npm run typecheck`（主 `tsconfig.json`） | **本机未通过，与本改动无关**：`ui/src/main.ts` 两处 `TS2307`（`@zjarlin/scada-host/*` 无软链，`main.ts` 本次未改动）；`tsconfig.pages.json` 与 `tsconfig.html-in-canvas.json` 均 EXIT 0 |
| 第二批 108 条的形状（像素） | **本机已看**：6 张联系表逐格可辨认、可区分，判据（着色 5.5%–92%、长短边比例、贴边、部件数）脚本自证；**生产页面二次确认**（见上表浏览器行） |
| 放置/连线/导出 SVG（在画布上用这 108 条画图） | **已跑（2026-11-18 本机）**：`audit-batch2-canvas-export.mjs` 走生产导出引擎（`scada-kernel/src/graphics/scene-core.mjs`），不另写几何。108 条单图导出全合法（`data-scada-id` 合计 = 983 个部件：969 path + 14 text）；108 条同进 1500×1800 场景过 `validateScene` 且**无坐标被夹取**；76 条带 in/out 的图元连成 19 条链 / 57 条连线，导出 **803** 个唯一 id；**239 个声明端口逐个求锚点，239 可解析 / 0 失败**；三条负样本（坏端口名 / 自连 / 未知图元）均被拒；真实 Chrome 按每图元 bbox 区域采样，76 条全部着色（覆盖率最小 0.132、中位 0.327）。产物 `artifacts/symbols-batch2/canvas-export-20261118.json` + `canvas-pipeline.png` |
| 图元工坊浏览器套件（`test:symbol-library:browser` / `test:global-symbols:browser`） | **已在 182 跑通（2026-11-18，当前源码）**：`verify-symbol-library.mjs` 七条全 PASS、`verify-global-symbols.mjs` 九条全 PASS。修掉两处用例与产品脱节：①编辑器元数据从 3 个输入变成 5 个（新增宽/高）；②夹具仍打旧端点 `/iot/scada-asset/resource`，而产品早已改走 `/iot/scada-asset/symbols*`（整租户端点会连画面与变量一起覆盖）；标题也从「新建项目图元」改为「新建全局图元」。证据 `artifacts/symbols-batch2/browser/{symbol-library,global-symbols}/` |
| Flyway 记账 | 见上表「后端制品重新构建 / Flyway 记账」：`20261118.010000` 尚未写入 `flyway_schema_history`，下次发布自动补记 |

## 明确不做

- **不动 `scada-3d` 的 `SYMBOL_EQUIPMENT_TYPES`**：3D 设备族是转换规则，仍留在 `bridge.mjs`，不进数据库。
- **不做图元的运行时热改**：改几何仍走迁移（新版本迁移 + 生成器），不在线上直接 UPDATE 资产。
- **不把内置图元做成可写**：非 `custom_` 前缀一律只读，要改就复制成项目图元。
- **不在工程包里搬内置图元**：导出过滤、导入拒绝，避免 406 KB 几何在包间复制。
- **不改已应用的迁移**：`V20261117_010000` 一旦应用就不可回改，新增图元要新开版本（第二批即 `V20261118_010000`）。
- **不手改第二批合并产物**：`industrial-symbols-batch2.json` 由 6 组 SVG 源编译合并生成；要改形状改
  `fixtures/src/batch2/<group>.json` 再跑 `compile-symbol-sources.mjs` + `merge-symbol-batch2.mjs`。
- **不重排 `batch2-plan.json`**：清单顺序即资产 id 顺序，重排会让已发布的图元引用指向另一条图元。

规格见 [`industrial-symbol-catalog.feature`](./industrial-symbol-catalog.feature)。
