# Canvas Kernel

通用 LeaferJS 画布内核，提供画布生命周期、坐标与缩放、图元插件契约、属性/事件/界面贡献、注册表校验和 DAG 自动布局。模块不包含 SCADA、流程、大屏或表单业务语义。

仓库内通过 `@studio/canvas-kernel` 或 `packages/canvas-kernel/src/index.ts` 消费。当前未发布为独立 npm 制品。

- 公共入口：`ui/src/index.ts`
- 插件契约：`ui/src/plugin/types.d.mts`
- 内置工业插件：`ui/src/plugin/industrial-symbols.mjs`
- 插件开发 Skill：`skills/symbol-plugin-authoring/SKILL.md`
- Agent 使用与验证边界：[`AGENTS.md`](./AGENTS.md)
