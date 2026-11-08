# Canvas Kernel

通用 LeaferJS 画布内核，提供画布生命周期、坐标与缩放、图元插件契约、属性/事件/界面贡献、注册表校验和 DAG 自动布局。模块不包含行业业务语义。

仓库内通过 `@zjarlin/canvas-kernel` 或 `packages/common/canvas-kernel/src/index.ts` 消费。当前未发布为独立 npm 制品。

- 公共入口：`ui/src/index.ts`
- 插件契约：`ui/src/plugin/types.d.mts`
- 内置工业插件：`ui/src/plugin/industrial-symbols.mjs`
- 插件开发 Skill：`skills/symbol-plugin-authoring/SKILL.md`
- Agent 使用与验证边界：[`AGENTS.md`](./AGENTS.md)

## 图元模板

`src/template/symbol-template.mjs` 让图元用 Vue 模板语法书写，编译成 catalog 的 `parts`：画布、SVG 导出与缩略图共用同一份产物，不引入第二套图形协议，也不执行 `eval`。

```js
import { renderSymbolTemplate, symbolTemplateSvg } from './src/template/symbol-template.mjs'

const template = `<template>
  <rect x="8" y="8" width="112" height="112" rx="12" :fill="state === 'alarm' ? hot : cold"/>
  <text x="64" y="120" font-size="14" fill="#e2f2ff">{{ label }}</text>
</template>`

const parts = renderSymbolTemplate(template, { state: 'alarm', hot: '#ef4444', cold: '#12314d', label: '1# 泵' })
const svg = symbolTemplateSvg(parts)
```

- 标签白名单：`template g rect circle ellipse line path polygon polyline text image`；坐标按图元尺寸（默认 128×128），`<g>` 只做分组与条件，不支持 `transform`。
- `<template>` 是可选的 SFC 风格外壳，纯透明容器（不吃任何属性）；写不写结果完全一致，只为让模板读起来像 Vue。
- 指令：`v-if / v-else-if / v-else / v-for`；绑定：`:attr="表达式"`；文本：`{{ 表达式 }}`。
- 表达式是白名单求值器（字面量、成员访问、算术/比较/逻辑/三元），不支持函数调用，拒绝 `constructor/__proto__/prototype`。
- 编译按源码缓存；失败抛 `SymbolTemplateError`，带 `line/column/detail`。
