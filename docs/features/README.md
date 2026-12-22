# 功能规格索引（按主题分文件夹）

一个主题一个文件夹，一个文件夹一个负责人。**改自己文件夹里的文件不算冲突，不用抢同一个 `.feature`。**

## 为什么这么切

`../app-plugin.feature` 是单文件 321 行。两个人同时改一个文件，Git 必然在同一个 hunk 上打架。
这里按「可独立验收的主题」切分，每个文件夹自带归属人与验收命令，谁负责谁改自己的目录。

## 目录

| 文件夹 | 主题 | 负责人 | 状态 |
|---|---|---|---|
| [`industrial-symbol-workshop/`](./industrial-symbol-workshop/) | 图元工坊在线制作、发布与使用三维图元 | 画布 + 前端 | 已实现，浏览器夹具验收通过，真实库未验 |
| [`published-drawing-pages/`](./published-drawing-pages/) | 图纸发布、固定快照与侧栏页面 | 画布+后端 | 部分实现，真实宿主集成 27/27 已验（跨图纸按真实菜单路由跳转、权限/歧义/无菜单、迟到响应、keepAlive 生命周期、草稿/发布隔离、回滚保留草稿、旧修订 409、响应裁剪）；固定路径与去菜单存在性宿主负样本各 1 条预期红，后端权限/歧义/缺参负样本各 2 tests/1 failure、恢复正样本 2/2；OpenAPI 未验收、未部署 |
| [`html-in-canvas-platform/`](./html-in-canvas-platform/) | 浏览器 / Electron 版本矩阵与能力探测 | 后端+桌面壳 | Chrome与Electron三组已验；桌面版本升级与生产打包CSP待验 |
| [`html-in-canvas-leafer/`](./html-in-canvas-leafer/) | 与 Leafer 主画布的共存规则 | 画布 | 独立叠层已归档；共享主画布/外壳待做 |
| [`html-in-canvas-hittest/`](./html-in-canvas-hittest/) | 命中测试、事件仲裁、可编辑控件 | 画布 | 文本/选区/select/date输入已复测；原生弹层与OS输入法待验 |
| [`html-in-canvas-runtime/`](./html-in-canvas-runtime/) | `<script>` / Vue / CSP / Shadow DOM | 画布 + 前端 | 构建期组件已接入；源码包编译/Monaco沙箱预览已验 |
| [`html-in-canvas-performance/`](./html-in-canvas-performance/) | 绘制预算与脏区 | 画布 | 当前叠层9场简单视觉基线已测；真实视觉/目标硬件预算待测 |
| [`everything-is-symbol/`](./everything-is-symbol/) | 一切皆图元：复合嵌套、状态作用域、图元表单弹窗 | 画布主责，后端配合 | 静态组合/固定快照/嵌套画布与SQLite已验；公开接口/状态/弹窗待做 |
| [`code-in-database/`](./code-in-database/) | 将代码存入数据库：纯组件、多文件、工坊细粒度预览编辑与 HTML-In-Canvas | 画布 + 前端，后端配合 | 多文件编译/工坊/真实HTTP与SQLite往返已验；版本固定/原生绘制待做 |
| [`industrial-symbol-catalog/`](./industrial-symbol-catalog/) | 工业图元目录以数据库为唯一事实源：名称、SVG 源码、编译后的 `parts`、端口与信号均从 `iot_scada_asset` 读取，应用源码不保存图元夹具或名称清单 | 画布 + 后端 | 静态图元改为界面直接编辑 SVG 并源码落库；运行态只消费编译后的 `parts`。历史迁移 SQL 仅作为已执行账本保留，全新环境通过数据包导入 |
| [`packages-from-registry/`](./packages-from-registry/) | 把 `packages/**` 逐层发布到 npm 公开 scope `@zjarlin`，让底座镜像与宿主不再连 monorepo 一起检出；现状实测 83 包 / 77 private / 5 个有 `build` / 53 个含 `workspace:*` | @owner-zjarlin | 未实施（2026-12-22 立项）；已知阻塞：`catalog:` 不会被 `npm publish` 展开（实测 tarball 仍为 `catalog:peer`）、产物化缺口、npm Trusted Publisher 需逐包备案 |
| [`ui-kit-package-split/`](./ui-kit-package-split/) | ui-kit 组件拆分：实际落地 `ui-ports` / `ui-theme` / `ui-icon` / `ui-overlay` / `ui-data-view` / `ui-form-kit` / `ui-uploader` / `ui-editor` / `ui-map-picker` / `ui-compose`；导航展示控件归 `navigation`，可见性轮询归 `ui-foundation`，`ui-kit` 只保留 Element Plus/端口装配与全局类型 | 前端 | 批次 0–1 已完成，批次 2–5 待实施；10 个新包独立 `vue-tsc`、UI 两份 program、1055 项宿主测试、36 个组件文档、41/41 真实 Chromium 截图、功能包/页面符号/组合/内聚门禁全绿；182 生产部署仍单独验收 |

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
