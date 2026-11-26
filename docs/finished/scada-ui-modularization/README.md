# SCADA UI 模块化规划

本主题的拆包部分已由 [scada-feature-packages](../../features/scada-feature-packages/README.md) 实施；本页保留 CodeQL 可达性基线与原始规划，不再作为待办。

负责人：@owner-canvas。范围：`studio/packages/biz/scada-ui` 的模块边界、依赖方向与后续拆包路线。
规格：[scada-ui-modularization.feature](./scada-ui-modularization.feature)。

本页记录的是拆分**之前的**规划与 CodeQL 可达性基线：模块聚类判断、IoT assembly 目录重排和三组已被证据确认的
import cycle 消除。实际拆包（12 个功能包、包级边界门禁）已在 [scada-feature-packages](../../features/scada-feature-packages/README.md) 完成，
本页的结论与目标边界表只作为当时的判断依据保留，不再当作待办清单。

不做：本轮不改 SCADA 运行行为、不移动 `scada-ui` 的大目录、不拆 workspace 包、不替换现有图元协议，也不把目录改名当成模块边界完成。

[`scada-ui-modularization.feature`](./scada-ui-modularization.feature) 的 `@planned` 标签与每条 `# 尚未实现` 注释
记录的是拆分前的状态，保留作为历史基线，不随拆包回改：现行契约与证据以
[scada-feature-packages](../../features/scada-feature-packages/README.md) 为准。

## 当前基线

以 2026-11-14 工作树静态计数为准：`scada-ui/src` 下 `.vue/.ts/.mjs/.mts` 共 **304 文件 / 46,107 行**；其中 `graphics` 为 **177 文件 / 22,599 行**，文件数占全包约 58%、行数约占 49%。这些是规模基线，不是模块质量结论。

### CodeQL 可达性结果

分析使用 CodeQL CLI `2.26.4`、`codeql/javascript-all` `3.0.0`，在仓库根建立 `javascript-typescript` 数据库，并用两个只读自定义查询输出 source-to-source 的 resolved import 与 call 边。查询包位于 `/tmp/water-treatment-codeql-pack`，原始结果位于 `/tmp/water-treatment-root-imports-20261114.csv` 与 `/tmp/water-treatment-root-calls-20261114.csv`。CodeQL 能给出可解析的静态引用、扇入/扇出和强连通分量；业务簇仍要结合目录职责与调用语义判断，工具不会自动回答“这个模块该不该独立”。

全仓导入图包含 1,262 个原始文件节点；收窄到 `ui/src` 与 Studio `packages/*/src` 后有 **983 节点 / 2,134 条唯一源码边**。生产源码投影为 **894 节点 / 1,990 边**，文件级只有一个 SCC：`iot/ingestion/SchemaInput.vue ↔ SchemaFields.vue`。这是递归表单渲染的显式双向依赖，已在两侧用中文注释登记，不属于待清理的隐藏循环。调用图有 1,051 条源码内文件调用边；4 个文件级调用 SCC 都发生在测试文件与其被测实现之间，没有形成额外的生产模块依赖结论。

包级图是 **26 节点 / 49 条边 / 0 SCC**，宿主 `ui` 只依赖包入口。`scada-ui` 内是 **278 节点 / 620 条 import 边 / 0 文件级 SCC**。因此当前问题不是“文件互相 import 成环”，而是大量文件通过扁平根模块共享类型和实现，形成**目录级大 SCC**：`graphics`、`workspace`、`project-assets`、`published-pages`、`host`、`api` 与 `views` 仍围绕同一批根文件交叉引用。只按目录做物理切断会立刻断链。

`graphics` 现在同时在承担：

- 场景模型、校验、命令、SVG 导出和运行时呈现；
- Vue 编辑器、画布交互、属性面板和选择工具；
- 图元目录、图元作者、源码包、HTML/Chart/Vue 图元；
- FBD、CAD 导入、3D bridge 和组合图元；
- 页面运行器和发布页面之间的共享图形能力。

文件已经按一部分技术能力分目录，但 `scene`、`graphics`、`workspace`、`project-assets` 与 `published-pages` 之间仍有隐式共享状态。继续在一个包内横向拆文件夹只会增加路径深度，不能形成可验证的模块边界。

## 目标边界

| 模块 | 负责 | 明确不负责 |
| --- | --- | --- |
| `scada-core` | 画布数据结构、命令、校验、图元目录接口、纯运行时解析 | Vue 编辑界面、HTTP、宿主路由、具体菜单 |
| `symbol-authoring` | 图元库、作者表单、源码包、HTML/Chart/Vue 图元编辑 | 画面工程列表、运行链接 |
| `drawing-workspace` | 画面编辑工作台、选择/属性/交互、工程导入导出、设备绑定 | 发布页面路由、运行态鉴权 |
| `published-runtime` | 已发布画面加载、运行数据刷新、全屏运行入口 | 编辑命令、草稿保存、管理菜单 |
| `fbd` / `cad` / `3d` | 各自协议、转换、呈现和测试 | 反向依赖编辑工作台或发布页 |

`common/canvas-kernel` 继续作为跨 UI、后端和桌面宿主的纯模型来源。`scada-ui` 内的模块可以依赖 kernel，但不能把 kernel 变成 `scada-ui` 的第二份业务接口。宿主能力继续经 `configureCanvasWorkspace`、请求客户端和发布资源端口注入。

## 推进顺序

1. **先抽 `scada-core`**：场景数据结构、命令、校验与 catalog contract 先得到独立边界。当前 `graphics/scene-core.mjs` 仍 import `project-assets/data-binding.mjs` 和 `fbd/model.mjs`；这两个依赖必须改为注入的绑定/组合校验端口，core 才能不依赖编辑业务。core 禁止 Vue、HTTP、路由和 UI 页面。
2. **建立稳定 facade**：`graphics/scene.mjs` 继续作为场景模块的 facade，catalog/runtime 若需跨模块使用也各自提供稳定入口。FBD、CAD、3D 和 composition 不得继续穿透到 graphics 根目录的随机实现文件。3D 对 `views/scada/text-to-3d/industrial/dsl.mjs` 的反向依赖移入 3D 自己的纯模型层，或改由 contract 注入。
3. **隔离发布运行态**：`published-pages` 目前直接进入 `workspace`、`project-assets` 与图形实现。先抽运行态 view/resource contract，让发布页只加载已发布数据、运行时渲染和取数能力，不装载编辑工作台、草稿命令或资源管理器。
4. **拆 editor authoring**：先消掉 `workspace ↔ project-assets` 的目录双向边，改由 asset API/storage contract 连接；再把选择/属性 FBD 控件从 graphics 根迁到绘图工作区，图元作者只消费 core contract。
5. **最后才提取包**：建议候选为 `scada-core`、`symbol-authoring`、`published-runtime` 和稳定后的叶模块。前四步没有通过依赖和运行测试前，不先改 package 名制造“已完成拆分”的假象。

图中的主要流量也决定这个顺序：`graphics` 持续向 workspace、runtime、project-assets 提供实现；`project-assets` 与 `workspace` 双向引用；FBD 有 13 条、CAD 有 3 条、3D 有 6 条直接穿透到 scene/catalog/runtime 根文件。先稳定 core 与 facade，后续每一步才有可机械验收的边界。

## 验收要求

每一步都要有机械门禁，而不是只看目录：

- 对目标模块重建 CodeQL 图，输出 import 边和 SCC；允许的递归仅写入白名单并说明原因。
- core 的静态依赖中不得出现 `.vue`、`element-plus`、`axios`、Vue Router、`project-assets` 或系统页面包。
- 每个 slice 的 `public.ts` 是唯一跨 slice 入口；禁止用动态 import 掩盖反向依赖。
- FBD、CAD、3D 只通过场景 facade 和各自 contract 取能力，不得反向 import drawing workspace；3D 不得 import `views/scada/**`。
- published runtime 不得依赖编辑 workspace、草稿保存命令或 `project-assets` 的编辑器组件。
- 除 `SchemaInput.vue ↔ SchemaFields.vue` 的显式递归渲染白名单外，新增文件级 SCC 为零。
- 聚焦纯模型单测、类型检查和受影响浏览器用例；运行证据在 182 TeamCity 采集。
- 未跑构建、类型、单测和浏览器验收前，状态只能写“规划/静态检查”，不得写“已拆分完成”。

验收命令（仓库根）：

```bash
node docs/tools/check-feature-docs.mjs
node studio/scripts/feature-package-check/cli.mjs
node studio/scripts/page-symbols/verify-input-contract.mjs /Users/zjarlin/projects/water-treatment
git -C studio diff --check
```

运行验收：`corepack pnpm typecheck` 与相关包单测本地可跑（2026-11-21 实测 `scada-*` 448 条全绿），宿主生产打包和受影响页面浏览器用例必须在 182 TeamCity 执行；浏览器部分本机未验证，不声称通过。

## 归档（2026-11-26）

- **基线提交**：`50727746`（2026-11-22，本目录最后一次改动）；本主题的分析基线采集于 2026-11-14
  （CodeQL CLI `2.26.4` / `codeql/javascript-all 3.0.0`，原始结果在 `/tmp/water-treatment-root-imports-20261114.csv`
  与 `/tmp/water-treatment-root-calls-20261114.csv`）。
- **归档判据**：本主题的角色是**规划与可达性基线**，不是待办实施项。它给出的结论已全部交付给
  [SCADA 按功能拆包](../../features/scada-feature-packages/README.md)：拆包实际完成（12 个功能包、包级边界门禁），
  该主题在 182 验收（591 条单测、441 条模型测试、40 条 catalog、211 条页面目录、`typecheck`/`lint`/`build`、
  浏览器 15/15）并有验收提交 Studio `aa630cd7` / 宿主 `73779e8`。本页的 CodeQL 结论（含
  `iot/ingestion/SchemaInput.vue ↔ SchemaFields.vue` 唯一文件级 SCC 是显式递归表单）仍被
  `scada-feature-packages` 引用为依据。
- **`.feature` 的 `@planned` 与 7 处 `# 尚未实现` 是有意保留的历史基线**，描述的是拆分**之前**的状态，
  不随拆包回改，也不代表未完成工作；现行契约以 [scada-feature-packages](../../features/scada-feature-packages/README.md) 为准。
- **残留（不在本主题内）**：仓库结构在 2026-11-25 已变动，`packages/biz/scada-ui` 现为
  `packages/biz/scada/scada-ui`，本文引用的路径按原样保留作为历史记录；拆包后的新增范围
  （如大屏/驾驶舱）由各自主题维护。
- **回看入口**：`node studio/scripts/feature-package-check/cli.mjs`（包级边界现状）；
  CodeQL 基线可照本文命令重跑，但需重新建库，`/tmp` 下的原始 CSV 不保证还在。
