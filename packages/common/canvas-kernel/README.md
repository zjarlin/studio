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

### 为什么模板里没有 `h()`、组件和 `@click`

模板是**保存在数据库里的资产**，由 `compileSymbolTemplate` 在浏览器、桌面、图库缩略图与 JVM 校验四处共用；它不是 `.vue` 文件，也不会交给 Vue 运行时编译器。

| 想要的能力 | 模板里的答案 | 正确入口 |
| --- | --- | --- |
| `h()` 动态创建节点 | 用 `v-if` / `v-for` + 静态标签表达 | 真需要任意 DOM/Vue 结构时写**图元插件**的 `component`（`SymbolPlugin.component`，内部可以 `h()`） |
| `@click` / `v-on` | 模板不支持，报错会指出正确入口 | 画布上**选中图元节点**，在「事件绑定」里配 `CLICK` / `DOUBLE_CLICK` / `POINTER_*` / `TIMER` + 动作（`SHOW_MESSAGE`、`SET_VARIABLE`、`HTTP_REQUEST`……） |
| `v-model` / `v-show` / `v-html` | 不支持 | 值来自节点 `config` 与运行期读数，插件用 `component` 承载双向绑定 |
| `<script>` | 拒绝 | `RUN_SCRIPT` 动作调用项目里已保存的脚本资产（JVM 执行） |

原因：事件属于**图元实例**（画布上的一个节点），不属于图元**定义**。同一份图元被拖到两张画面上，每个节点可以有不同的事件与目标，这些差异存在 `scene.nodes[].eventBindings`，由 `events.mjs` 的白名单协议校验、后端 `ScadaDrawingEvents.kt` 复核。把 `@click` 写进模板会把「定义」和「实例」混成一份真相源。
- 编译按源码缓存；失败抛 `SymbolTemplateError`，带 `line/column/detail`。
