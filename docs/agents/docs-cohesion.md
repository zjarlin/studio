# Feature 文档归档与文档/截图内聚

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## Feature 文档归档

- 完成约定范围并记录证据的 `.feature` 与 Markdown 功能计划移入 `docs/finished/`，同步修正引用；日常检索、规划和进度汇报默认排除该目录，不重复跟进。
- 混合文档拆出完成阶段，活动文档保留未完成项和必要上下文；缺少约定验收证据时不得标为完成。
- 功能进度由活动规格唯一维护；模块 README、API 与使用说明仍就近保留，不随 feature 归档。消费宿主可在自己的活动索引链接 Studio 规格，不复制一份状态清单。

## 文档与截图内聚

- 组件/功能的 README、截图、示例是它的**一部分**，跟着实现走：`packages/<bucket>/<pkg>/frontend/components/<component-name>/README.md` 与同目录 `docs/*.png`（目录 kebab、文件 Pascal）。
- 组件目录只有两层语义：`frontend/components/<component-name>/` 是组件本身，`frontend/components/high-level/<component-name>/` 是**唯一允许的分组**（权限门、内容外壳、集合矩阵、注册表解析器、整页兜底这类「模板里只剩结构或插槽」的组合件）。分组只有一层，`high-level/` 自身不是组件；判据与迁移清单见 [界面组件约定](../../packages/vue-component-convention.md) §3.2 与 [分组说明](../../packages/common/ui-kit/frontend/components/high-level/README.md)。
- 包级 `README.md` 只做索引：组件表里放相对链接（`./frontend/components/table/README.md`），不复制正文、不托管图片。
- 禁止 `docs/components/`、`docs/screenshots/`、`assets/gallery/` 这类跨组件聚合图片目录。图片唯一副本必须和它描述的组件同目录，否则组件包被单独复用/搬走时文档立刻失效，同时两份文件会在不同时间点各自更新。
- 截图产物路径写在生成工具的用例清单里（`ui/scripts/component-shots/cases/catalog.mjs`），一律指向组件自己的 `docs/`；工具集中，产物不集中。
- 新增 UI 组件时同时补它的 `README.md` 与至少一张真实渲染截图；无法截图（依赖外部密钥、真实后端、硬件）的组件，在 README 里写明**为什么没有**，不留空占位。
- 这条约束**已由门禁强制**，不要只当作风格建议：`bun run test:component-docs` 会检查每个组件都有 README、截图落在自己 `docs/` 且被 README 引用、无死图、无图必须写明原因。新增组件时它会直接红，比事后补文档省事。
- 组件 `README.md` 是给人读的，**不参与** Prettier 文档格式化：本仓没有 markdown 格式门禁（`bun run check` 只跑 test / typecheck）。不要为对齐表格跑 `prettier --write **/*.md`，那会重排中文段落与实际表格列宽，让 diff 失去可读性。
