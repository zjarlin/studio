# 工业图元目录存数据库（定义是数据，不是代码）

**状态：2026-11-17 已实现，本机静态验收全绿（`npm test` 同组 glob 592/592、`test:catalog` 40/40、`vue-tsc -p tsconfig.symbol-composition.json` EXIT 0）；182 上的 Kotlin 四例、`verify:page-catalog` 211 条与浏览器验收未跑，PG 种子执行未验证，故标 `@implemented-unverified`。未 commit、未部署。**

范围：把 254 条工业图元（`machines` 34 / `valves` 38 / `vessels` 26 / `treatment` 64 /
`instruments` 48 / `pipes` 44）从 `studio/packages/common/canvas-kernel/src/catalog/catalog.mjs`
的硬编码字面量，迁成 `iot_scada_asset` 里 `kind='SYMBOL'`、`tenant_id=0` 的全局资产：
几何由 PostgreSQL 与 SQLite 两份**项目内迁移脚本**交付，前端与画布内核只按 `code` 引用。

负责人：`@owner-canvas`（画布内核协议、前端注入、种子夹具与生成器）与后端 `iot-scada` 共同维护。

## 为什么必须落库

图元是**内容**，不是**行为**：254 条几何合计约 284 KB 字面量，只有数据没有分支。写在 `.mjs` 里有四个具体代价：

1. **改一条要发一次版**：调一个阀门形状就得改代码、跑构建、重新部署整套前端；
2. **事实源分裂**：库里已有 `iot_scada_asset.kind='SYMBOL'` 的完整资产系统（版本、历史快照、租户、只读保护），
   代码里再放一份就等于同一概念两套实现，且没有任何一致性约束；
3. **无法按部署裁剪**：不同现场要的图库不一样，代码打包死了只能全带或全不带；
4. **不可审计**：谁在什么时候把哪个图元的几何改成什么样，资产历史表能回答，代码字面量回答不了。

落库后仍然保留「代码里那份」的部分只有**协议**：分类/状态常量、`validateSymbolDefinition`、`findSymbol`。
规则与形状校验留在代码里是对的——那是行为，不是内容。

## 数据流

```
fixtures/industrial-symbols.json          ← 唯一事实源（254 条，开发时编辑这里）
        │
        ├─ scripts/scada-symbols/build-seed-migrations.mjs   → 生成两份迁移（不手改）
        │        ├─ db/migration/…/V20261117_010000__seed_industrial_symbols.sql        （PostgreSQL）
        │        └─ db/migration-sqlite/…/V20261117_010000__seed_industrial_symbols.sql （SQLite）
        │
        └─ 单测与验收 Probe 直接读它（不经过数据库，本地可跑）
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
| 事实源 | `packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json` | 254 条图元定义（开发时唯一要改的文件） |
| 生成器 | `scripts/scada-symbols/build-seed-migrations.mjs` | 夹具 → PG + SQLite 两份迁移；`--check` 判过期 |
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
node studio/scripts/scada-symbols/build-seed-migrations.mjs --check   # EXIT 0：两份迁移与夹具同源
node studio/scripts/scada-symbols/check-seed-migrations.mjs          # EXIT 0：字面量可独立复算
node studio/scripts/scada-symbols/verify-seed-sqlite.mjs             # EXIT 0：内存 SQLite 真跑一遍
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

**182（构建机，本机不跑；未跑即不得声称通过）**：

```bash
cd studio && ./kotlin test -m iot-scada      # 含 IndustrialSymbolSeedMigrationTest 四例
cd ui && npm ci && npm test && npm run test:catalog && npm run typecheck && npm run lint && npm run build
cd ui && npm run test:symbol-library:browser && npm run test:global-symbols:browser
```

预期口径：`npm test` 应为 **592/592**、`test:catalog` 40/40（这两项本机已按同一组测试跑过）。数字对不上就是有回归，
不要拿「本机绿过」抵账——本机跑的就是上面那条同一组 glob 的命令，不是另一套用例。

后端四个用例覆盖：种子身份与字节可复算、重复执行幂等、已有同 code 时保留原图元、
内置图元拒绝改写/归档且不进工程包。

## 已知未验收（截至 2026-11-17）

| 项 | 状态 |
| --- | --- |
| PostgreSQL 种子执行 | **未验证**。SQLite 已用 `node:sqlite` 验过；PG 的 `DO $industrial_symbols$` 块没有任何证据，需在 182 带 PG 的实例上跑 `./kotlin test -m iot-scada` |
| Kotlin 单测四例 | **未跑**（本机不构建） |
| 前端单测 `npm test`（全量 glob，含 `ui/test` + `common` + `system-user` + `scada-*`） | **本机已跑 2026-11-17：592/592，0 fail / 0 skip**（与 `npm test` 同一组 glob，`.mjs` 直跑不构建）；182 上仍是 592 |
| `canvas-kernel/src/catalog/catalog.test.mjs` | **本机已跑：13/13** |
| `vue-tsc -p tsconfig.symbol-composition.json`（改到的 `Probe.vue` / `IndustrialLibrary.vue` / `SymbolPreview.vue`） | **本机已跑 2026-11-17：EXIT 0**。首跑抓出 3 条真实回归并已修：`findSymbol` 的 `catalog` 转必填后 `SymbolPreview` 的 `boolean`/`undefined` 不匹配、`IndustrialLibrary` 的 `watch` 解构退化成 `unknown[]`、探针把 JSON 夹具当 `SymbolDefinition[]` 直接用（`equipmentType` 是 `string` 不是枚举） |
| `npm run typecheck`（主 `tsconfig.json`） | **本机未通过，与本改动无关**：报 `ui/src/main.ts` 两处 `TS2307`（`@zjarlin/scada-host/*` 在本机 `ui/node_modules/@zjarlin` 下没有软链；`main.ts` 本次未改动）；`tsconfig.pages.json` 与 `tsconfig.html-in-canvas.json` 本机均 EXIT 0 |
| `test:catalog`（40 条） | **本机已跑 2026-11-17：40/40**（`vitest run --config vitest.catalog.config.ts`，读现有 `node_modules`，未安装、未构建） |
| `verify:page-catalog`（211 条） | **本机跑不了**：`✗ 采集真实工作树失败：依赖未安装：@zjarlin/iot-assembly-ui`（本机 `ui/node_modules/@zjarlin` 缺软链，靠 `npm ci` + `prepare:page-catalog` 生成），留 182 的 `npm run verify:page-catalog -- --built` |
| 浏览器：图库面板显示 254 条、放置/连线/导出 SVG | **未跑** |
| 已发布页面的历史快照补齐 | 只有单元测试覆盖，无真实页面证据 |

## 明确不做

- **不动 `scada-3d` 的 `SYMBOL_EQUIPMENT_TYPES`**：3D 设备族是转换规则，仍留在 `bridge.mjs`，不进数据库。
- **不做图元的运行时热改**：改几何仍走迁移（新版本迁移 + 生成器），不在线上直接 UPDATE 资产。
- **不把内置图元做成可写**：非 `custom_` 前缀一律只读，要改就复制成项目图元。
- **不在工程包里搬内置图元**：导出过滤、导入拒绝，避免 284 KB 几何在包间复制。
- **不改已应用的迁移**：`V20261117_010000` 一旦应用就不可回改，新增图元要新开版本。

规格见 [`industrial-symbol-catalog.feature`](./industrial-symbol-catalog.feature)。
