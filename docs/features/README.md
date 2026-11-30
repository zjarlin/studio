# 功能规格索引（按主题分文件夹）

一个主题一个文件夹，一个文件夹一个负责人。**改自己文件夹里的文件不算冲突，不用抢同一个 `.feature`。**

## 为什么这么切

`../app-plugin.feature` 是单文件 321 行。两个人同时改一个文件，Git 必然在同一个 hunk 上打架。
这里按「可独立验收的主题」切分，每个文件夹自带归属人与验收命令，谁负责谁改自己的目录。

## 目录

| 文件夹 | 主题 | 负责人 | 状态 |
|---|---|---|---|
| [`published-drawing-pages/`](./published-drawing-pages/) | 图纸发布、固定快照与侧栏页面 | 画布+后端 | 部分实现，真实宿主集成 27/27 已验（跨图纸按真实菜单路由跳转、权限/歧义/无菜单、迟到响应、keepAlive 生命周期、草稿/发布隔离、回滚保留草稿、旧修订 409、响应裁剪）；固定路径与去菜单存在性宿主负样本各 1 条预期红，后端权限/歧义/缺参负样本各 2 tests/1 failure、恢复正样本 2/2；OpenAPI 未验收、未部署 |
| [`html-in-canvas-platform/`](./html-in-canvas-platform/) | 浏览器 / Electron 版本矩阵与能力探测 | 后端+桌面壳 | Chrome与Electron三组已验；桌面版本升级与生产打包CSP待验 |
| [`html-in-canvas-leafer/`](./html-in-canvas-leafer/) | 与 Leafer 主画布的共存规则 | 画布 | 独立叠层已归档；共享主画布/外壳待做 |
| [`html-in-canvas-hittest/`](./html-in-canvas-hittest/) | 命中测试、事件仲裁、可编辑控件 | 画布 | 文本/选区/select/date输入已复测；原生弹层与OS输入法待验 |
| [`html-in-canvas-runtime/`](./html-in-canvas-runtime/) | `<script>` / Vue / CSP / Shadow DOM | 画布 + 前端 | 构建期组件已接入；源码包编译/Monaco沙箱预览已验 |
| [`html-in-canvas-performance/`](./html-in-canvas-performance/) | 绘制预算与脏区 | 画布 | 当前叠层9场简单视觉基线已测；真实视觉/目标硬件预算待测 |
| [`everything-is-symbol/`](./everything-is-symbol/) | 一切皆图元：复合嵌套、状态作用域、图元表单弹窗 | 画布主责，后端配合 | 静态组合/固定快照/嵌套画布与SQLite已验；公开接口/状态/弹窗待做 |
| [`code-in-database/`](./code-in-database/) | 将代码存入数据库：纯组件、多文件、工坊细粒度预览编辑与 HTML-In-Canvas | 画布 + 前端，后端配合 | 多文件编译/工坊/真实HTTP与SQLite往返已验；版本固定/原生绘制待做 |
| [`industrial-symbol-catalog/`](./industrial-symbol-catalog/) | 工业图元目录存数据库：578 条几何（批 1 254 + 批 2 108 + 批 3 108 + 批 4 108）随 PG + SQLite 迁移分四批种入 `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），代码只留协议；内置只读、工程包不搬它们 | 画布 + 后端 | 2026-11-18 已实现并**已在 182 生产库落地**：`SYMBOL` 269→377→485→**593**（内置 578，批 2 / 批 3 / 批 4 各 108 条都带 CREATE 历史与 `SCADA_SYMBOL` 节点，重跑幂等、digest/字节数/快照三方复算 108/108）；本机静态验收全绿（生成器 `--check` 十份迁移（四批 + 2 份修订，含修订基点）、字面量复算 578 条、SQLite 真执行四批 578 条、13/13 catalog 单测、`npm test` 同组 glob 592/592、`test:catalog` 40/40、`vue-tsc -p tsconfig.symbol-composition.json` EXIT 0）；公网 `water-treatment.lyokm.cn/admin/#/scada/symbols` 实测「共 593 个全局图元」、DOM 卡片 593 张且内置 578 条分类计数与库内一致（pipes 98 / instruments 102 / treatment 118 / valves 92 / machines 88 / vessels 80）、批 4 的 108 条全在列（0 missing / 0 mismatch）；182 的 Kotlin 五例已于 2026-11-18 复跑（`./kotlin test -m iot-scada` 176/176，含种子五例；批 4 后本机已同步 `batch4` 条目；**修订批次 1 后又补了修订断言（`revisions` 声明、当期历史 `= asset.revision`、`custom_*` 过滤），仍需在 182 再跑一次留证**）；`verify:page-catalog` 已在 182 跑通（真实工作树 274 条 = 目录 8 / 页面 46 / 按钮 220）、`test:symbol-library:browser`（7/7）与 `test:global-symbols:browser`（9/9）也已在 182 用当前源码全 PASS；画布装配三批都已验（`audit-batch-canvas-export.mjs --batch 2/3/4` EXIT=0：批 3 108 条放置无越界、272 个端口全部可解析、23 条链 69 连线、导出 984 个唯一 id、Chrome 区域采样 92/92 着色；批 4 93 条可连接图元、24 条链 69 条连线、导出 1114 个唯一 id、Chrome 区域采样 93/93 着色、最小 0.166 / 中位 0.391）；Flyway history：`20261118.010000`（rank 424，`checksum=-69986541`）与 `20261118.020000`（rank 425，`checksum=831902954`）都已在册；`20261119.010000`（批 4，rank 426，`checksum=-836392704`）已由后端发布自动补齐；**修订批次 1**（`20261120.010000`，2 条 UPDATE）已于 2026-11-18 在 182 生产库执行（`SYMBOL` 593 / 历史 986 / 图元节点 597、重跑幂等、986/986 digest 复算），Flyway 尚无该行（`checksum` PG `-2106806523` / SQLite `434027150`，下次发布补记）；接口 `GET /admin-api/iot/scada-asset/symbols` 复验 200 / 593 条 / 两条 `revision=2`（不带 `tenant-id`）；Studio `2018fa7a` / 宿主 `6f6ec20` 已提交未推送 |
| [`ui-kit-package-split/`](./ui-kit-package-split/) | ui-kit 按功能拆成最小可用包：`ui-foundation` / `ui-ports` / `ui-transport` / `ui-navigation` / `ui-icon` / `ui-overlay` / `ui-form-kit` / `ui-data-view` / `ui-uploader` / `ui-editor` / `ui-map-picker` / `ui-compose` / `ui-theme` / `ui-demo-seed`，系统域契约与登录页迁出 common，`ui-kit` 只留装配壳 | 前端 | 清单已定稿并按逐文件归属对账（254 文件 / 17997 行零重复零遗漏，含依赖矩阵与 6 批顺序）。**批次 0 已落地**（2026-11-25 本机）：删 6 个零引用 hook + `formRules` + `page.css` 4 处死规则 + `constants.ts` 25 个零引用枚举 + 自引用 peer；五项静态门禁全 EXIT 0、ui-kit 单测 91/91、两个 `vue-tsc` program 全绿（覆盖 72 个 ui-kit 源文件 / 1759 文件 program）。**批次 1 已落地**（2026-11-26 本机）：`utils/` 16 个 + `types/` 4 个文件按八组（value/style/time/file/log/vue/enum/types）迁进 `packages/common/components/ui-foundation`，93 个消费文件说明符改写、19 个功能包补 peer 声明、四处别名同时登记、4 个测试随迁、`page-symbols/adapt.mjs` 两处硬编码路径改到新位置；独立 `tsc -p tsconfig.json` 与两个宿主 `vue-tsc` program、五项门禁、新包 14 条单测全 EXIT 0。批次 2–5 未做 |

已完成的首个产品切片与原始证据：[ComponentLayer 独立叠层](../finished/html-in-canvas-component-layer/README.md)。它不代表上面六组研究全部完成。

2026-11-13：[canvas-ui 单组件决策](../finished/canvas-ui-adoption/README.md) 已归档，当前不采纳。Ripple 在真实原生叠层中呈黑块，DOM 回退正常；保留失败证据，未将候选加入产品。

## 每个文件夹的固定结构

```
<topic>/
  README.md        # 一句话范围、负责人、验收命令、明确不做
  <name>.feature   # 规格（中文、Gherkin、Rule 分组、场景编号）
```

## 与既有 `../app-plugin.feature` 的关系

那边是**一个**插件体系总规格，不搬、不拆、不复制状态。这里只放画布/DOM 合成这条线的规格。
完成并留下证据后，按 `../../AGENTS.md` 的归档规则移到 `../finished/`。

## 三条硬约定（所有文件夹共同遵守）

1. **`@owner-<name>` 标签**：`@owner-zjarlin`、`@owner-canvas`、`@owner-frontend`、`@owner-security`。改本目录之外的文件需要该目录 owner 同意。
2. **实测与推理分开写**：`Then` 里出现数字、版本号、像素值，必须是**某次真跑**的结果；推理出来的预期写在 `# 推理：` 注释里，不得写成 `Then`。
3. **证据必须可复现**：每个 `Scenario` 的验收证据要么是一条命令（`node --test …` / `curl …`），要么是 `/tmp` 下的实验目录名。不允许「已验证 OK」这种无证据表述。

## 可执行性（现状：规格文档，不是测试）

仓库当前**没有** cucumber 依赖，`app-plugin.feature` 也只是规格文档。本次不改变这个事实：

- 这些 `.feature` 是**人和 Agent 共享的契约**，不是 `bun run test` 的一部分。
- 要把某个文件夹变成可执行测试时，**在该文件夹内**加 `package.json` + `cucumber.mjs`，与其它文件夹互不干扰；
  不要改根 `ui/package.json` 的 `test` 脚本——那会让所有人的并行任务抢同一个文件。
- `ui/` 的 `tsconfig.json` 只 include `src/**`，`eslint` 只扫 `.ts/.vue`；把规格放在 `studio/docs/` 下不会被类型检查和 lint 扫到。

## 交付门禁

同意 `../app-plugin.feature` 的末条：**不得用弱证据宣称完成**。
本索引下任一 Scenario 标 `@done` 时，必须记录基线提交、执行命令与原始结果。

2026-11-13：可组合属性的服务端保存已通过隔离 SQLite 集成测试，证据移入 [保存验收归档](../finished/composable-properties-save/README.md)。PostgreSQL 用例因缺少测试库配置跳过，不计入本次通过范围。
