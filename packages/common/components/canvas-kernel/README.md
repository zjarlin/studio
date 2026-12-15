# Canvas Kernel（画布内核）

通用 LeaferJS 画布内核，提供画布生命周期、坐标与缩放、图元插件契约、属性/事件/界面贡献、注册表校验和 DAG 自动布局。模块不包含行业业务语义。

仓库内通过 `@zjarlin/canvas-kernel` 或 `packages/common/components/canvas-kernel/frontend/index.ts` 消费。当前未发布为独立 npm 制品。

- 公共入口：`frontend/index.ts`
- 插件契约：`frontend/plugin/types.d.mts`
- 工业图元插件工厂：`frontend/plugin/industrial-symbols.mjs`（`industrialSymbolsPlugin(symbols)`，图元定义由宿主传入）
- 插件开发 Skill：`skills/symbol-plugin-authoring/SKILL.md`
- 图元夹具（种子迁移的输入，也是单测数据源）：`studio/migrations/fixtures/scada-symbols/industrial-symbols.json`。源码树里不再有图元 JSON —— 几何的唯一事实源是数据库，单测与探针经 `frontend/catalog/symbol-database.mjs` 真跑 SQLite 迁移链读取
- Agent 使用与验证边界：[`AGENTS.md`](./AGENTS.md)

## 图元模板

`frontend/template/symbol-template.mjs` 让图元用 Vue 模板语法书写，编译成 catalog 的 `parts`：画布、SVG 导出与缩略图共用同一份产物，不引入第二套图形协议，也不执行 `eval`。

```js
import { renderSymbolTemplate, symbolTemplateSvg } from './frontend/template/symbol-template.mjs'

const template = `<template>
  <rect x="8" y="8" width="112" height="112" rx="12" :fill="state === 'alarm' ? hot : cold"/>
  <text x="64" y="120" font-size="14" fill="#e2f2ff">{{ label }}</text>
</template>`

const parts = renderSymbolTemplate(template, { state: 'alarm', hot: '#ef4444', cold: '#12314d', label: '1# 泵' })
const svg = symbolTemplateSvg(parts)
```

- 标签白名单：`template g rect circle ellipse line path polygon polyline text image`；坐标按图元尺寸（默认 128×128），`<g>` 只做分组与条件，不支持 `transform`。
- `<template>` 是可选的 SFC 风格外壳，纯透明容器（不吃任何属性）；写不写结果完全一致，只为让模板读起来像 Vue。

### 模板变量与运行态

`frontend/template/symbol-runtime.mjs` 是模板变量到画布参数的唯一求值入口：`templateScope(symbol, config)` 合并参数默认值与节点 `config`，`resolveSymbolParts(symbol, config, runtime)` 再把 `value`、`quality`、`state`、`label`、`fillFraction` 注入模板。图元工坊保存的 `template.parameters` 会自动出现在属性面板里，按节点覆盖；失败时回退到静态 `parts`，不会让整张画面渲染失败。
- 指令：`v-if / v-else-if / v-else / v-for`；绑定：`:attr="表达式"`；文本：`{{ 表达式 }}`。
- 表达式是白名单求值器（字面量、成员访问、算术/比较/逻辑/三元），不支持函数调用，拒绝 `constructor/__proto__/prototype`。

## HTML 图元

`frontend/template/html-symbol.mjs` 是第二种「图元定义」写法：作者写 HTML + CSS，图元按 128×128 排版后截快照绘制。

```js
import { htmlSymbolDataUrl, renderHtmlSymbol, sanitizeHtmlSymbol } from './frontend/template/html-symbol.mjs'

const html = sanitizeHtmlSymbol(renderHtmlSymbol('<b style="color:var(--sym-accent)">{{ label }}</b>', { label: '1# 泵' }))
const url = htmlSymbolDataUrl({ html, width: 128, height: 128, palette: symbolPalette('running') })
```

- 求值复用模板的表达式白名单（`{{ 表达式 }}`，无函数调用），变量自动成为图元参数；`resolveSymbolHtml()` 与 `resolveSymbolParts()` 并列，同样支持节点 `config` 覆盖与运行期 `value/state/label`。
- 两条路径分工不同，判据也不同。**静态快照**要的是一张没有行为的图片：丢弃脚本、`on*` 事件属性、`iframe/object/embed/link/meta/base/audio/video`、`javascript:`/`vbscript:` 与远程 URL，`@import` 和外链 `url()` 直接报错，图片只允许 `data:image/{png,jpeg,svg+xml}` 与 `#` 锚点。**实时文档**（`<iframe>` 里跑的）要的是作者写的页面真的跑起来：正文原样保留，`<script src>`、`onclick=`、`<iframe>`、`@import`、`url(https://…)`、`<object>` 一个字节都不删，CSP 只有 `*`（见下面的「不设安全边界」）。
- 快照用 `<foreignObject>` 包成 SVG data URL，交给 `Image` 绘制：**不依赖 html-in-canvas 新 API**，Electron 与旧 Chromium 都能显示；同一份产物同时服务画布、缩略图、大屏与 SVG 导出，不产生第二套图形协议。
- 取色通过 CSS 变量注入（`--sym-body/outline/muted/accent/accent-dim/warm`），随主题与状态变化。
- HTML 命名实体（`&nbsp;` `&middot;` `&mdash;` 等约 150 个）在清洗阶段转成数字引用。快照是 `image/svg+xml` 解析，XML 只认 5 个内建实体，`&nbsp;` 会让整张图 `naturalWidth=0`、设计态直接空白；未知实体按字面量转义成 `&amp;name;`，不再打断解析。
- `template` 与 `html` 互斥，同时存在会被 `validateSymbolDefinition` 拒绝。

### 整页源码：按 1440×900 设计视口排版，再 contain 缩进图元盒子

整段网页（含 `<!doctype>` / `<html>` / `<body>` 外壳）**且带宽度型 `@media`** 时，源码不再按图元盒子尺寸排版，而是固定按桌面设计视口 1440×900 排版，再等比 `contain` 缩放居中到 128×128（或任意图元尺寸）：

```js
import { htmlSymbolPageOf, htmlSymbolPageFit } from './frontend/template/html-symbol.mjs'

htmlSymbolPageOf(html)                                  // { width: 1440, height: 900 } | null
htmlSymbolPageFit({ boxW: 128, boxH: 128, pageW: 1440, pageH: 900 })  // { scale, x, y }
```

- 片段被包进 `<div class="scada-html-page" data-scada-page="1440x900">`，`html/body/:root` 选择器改写到这个容器上（它才是「那张纸」）。
- **宽度型 `@media` 在清洗阶段静态求值**：`max/min-width|height`、范围写法、`aspect-ratio`、`orientation`、`and`、`not`、`only` 都按设计视口判一次，命中的规则展开、不命中的丢弃；其余条件（`prefers-reduced-motion` 等）原样保留。
- 原因：`<foreignObject>` 里的 `@media` 按**外层 `<img>` 的 CSS 显示宽度**求值，不看 SVG 根宽也不看 `foreignObject` 尺寸。不静态求值，128px 的盒子必然命中 `max-width:660px` 的移动端分支，整页被裁成左上角一小块。
- 整页模式下 `vh/vw/vmin/vmax` 折算成设计视口像素（`100vh` = 900px）；片段模式仍折成 `%`（`100vh` → `100%`，即铺满图元盒子）。
- 判据刻意**只看宽度型 `@media`，不看 `vh/vw`**：把一张内联 SVG 或 data 图片包进 `<html><body>` 的「伪文档」不该被缩成指甲盖。
- 快照与实时 iframe 注入同一份 `htmlSymbolPageStyle()` 几何（带 `!important`），作者写的 `body{height:100%}` 压不扁这张纸；包装幂等，实时文档二次清洗不会把设计视口拆掉。
- **实时 iframe 也必须按 1440×900 真开框，缩放交给外层**：`htmlSymbolLiveViewport()` 给出 `{width:1440,height:900,scale,x,y}`，
  `HtmlLiveLayer.vue` / `HtmlSymbolStage.vue` 用外层盒子的 `translate+scale` 把它缩进图元尺寸，iframe 自身仍是设计视口。
  若直接把 iframe 做成 128px，页面脚本里的 `matchMedia('(max-width:660px)')` / `innerWidth` 会判成手机，
  自己把 SVG 的 `viewBox` 切成局部区域——这是 `@media` 静态求值之后仍然「点运行就裁切」的第二层根因（实测 `snap_vs_live` 11.9 → 1.1）。
  指针坐标同样按 `frame.scale` 反算回设计像素，点击才落在画面上看到的那个位置。

### 源码体积边界

模板、HTML、SVG、Vue 原始源码及路径 `d` 不设字符上限；取值脚本也不设字符或行数上限，实时内联脚本不截断。单条资产仍受后端 4 MiB 总字节总量约束（那是存储边界，不是安全策略），部件数量上限照旧。

Vue SFC 由宿主 `scada-ui` 按需编译成 HTML，`html.vueSource` 保留原始 SFC，`html.source` 保存运行产物。运行产物是一个**自包含 ES Module 文档**：内联整份 `vue.runtime.global.prod.js`，用 importmap 把 `vue` 解析到一份以 `globalThis.Vue` 为底的 `data:` facade，其余裸模块名交给 esm.sh，`import 'vue'`、动态 `import()`、`import.meta` 都能用。它在 iframe 里执行，但那个 iframe **不设 `sandbox`**（设了就等于拿掉 same-origin，Vue 的 `reactive` 跨边界、`import()` 的动态解析都会断），静态 SVG 导出不执行脚本。

### 不设安全边界（和 Vue SFC playground 一致）

图元库的定位是「作者自己的组件库」，作者 = 管理员，所以图元源码**按任意代码执行对待**，不存在沙箱、白名单、CSP 收紧：

- 实时文档的 CSP 是 `HTML_LIVE_CSP`（`default-src * data: blob: 'unsafe-inline' 'unsafe-eval'`，script/style/img/font/media/connect/worker/frame/child/object 全开）；
- iframe 不设 `sandbox`，`HtmlLiveLayer.vue` / `HtmlSymbolStage.vue` 都是；
- `sanitizeHtmlSymbolLive()` 原样返回作者源码，只保留 `htmlSymbolFragment()` 的**文档收敛**（head 样式搬进片段、`html/body` 选择器改写到根类、`vh/vw` 折算）——那是「粘一段完整网页进来也要在图元盒子里正确排版」的换算，不删内容；
- `symbol-source-package/compiler.mjs` 允许 `eval` / `new Function`，只拒 `require`（那是编译模型做不到，不是安全理由）；
- 能不能保存看 `htmlSymbolSavable()`：没有脚本的图元快照必须清洗出可见内容，**有脚本的图元快照只是缩略图兜底**，清洗失败不拦保存。这条改动是为了让「canvas + 脚本 + 远程图片」这类最常见的图元能存进去。

剩下的限制都只由「离线内联的编译模型」造成，安全上不再有任何理由加码：`require` / CommonJS、顶层 await、把 `@import` 与远程 `url()` 内联进离线包（CSS 里会原样保留）等。

### 裸 SVG 片段自动补外壳

矢量描摹（AI 描图、Illustrator 导出后手工删壳）最常见的产物是一串自闭合 `<path>`，
没有 `<svg>` 根元素。这种片段在 XHTML 里是未知标签，**保存能过、画面全白**。

`frontend/template/svg-fragment.mjs` 的 `wrapBareSvgFragment()` 在 `htmlSymbolFragment()` 末尾接手：

- 片段里**只有** SVG 图形（path / rect / circle / ellipse / line / polygon / polyline）、没有 `<svg>`、也没有 HTML 块（div / span / table…）时，按图形包围盒补 `<svg viewBox>`，并留 2% 边距；
- 片段里带 `{{ }}` / `v-*` / `:attr` 时坐标还不是最终值，**不按源码算包围盒**，直接用图元盒子尺寸当 viewBox；
- `<style>` 留在外壳外面（它是文档级选择器），`<script>` 移到 `</svg>` 之后（实时文档要能执行它）；
- 已有 `<svg>`、或 HTML 与图形混排（说明本来就不是纯 SVG）、或算不出任何坐标时原样返回，绝不二次包装。

`htmlSymbolFragment(source, size)` / `renderHtmlSymbol(source, scope, size)` / `sanitizeHtmlSymbol(source, size)` 的第三个参数就是这个兜底尺寸，常规 HTML 与它无关。

### HTML 里的 Vue 风格指令

`frontend/template/html-directives.mjs` 在**编辑期**把 `v-if / v-else-if / v-else / v-for / v-show / :attr / v-bind / <template>` 编译成纯 HTML 字符串，再走同一条快照与清洗管线：

```js
renderHtmlSymbol('<i v-for="r in rows">{{ r }}</i>', { rows: ['A', 'B'] }) // '<i>A</i><i>B</i>'
```

- 表达式仍是 `expression.mjs` 白名单，`v-for` 的局部变量不进参数表（`htmlTemplateVariables` 与 `htmlSymbolVariables` 同源）；
- `@click` 与非白名单指令（`v-model`、`v-html`…）**明确报错并给出替代入口**，不静默丢弃；
- HTML 指令继续使用纯表达式解释器（这条路径不执行脚本，所以能算静态快照）；需要完整 Vue 能力时走编辑器里的 `vue` 模式，SFC 在编辑期预编译成自包含 ES Module，在实时 iframe 里执行。

### 取值脚本引擎注入

HTML 图元的取值脚本默认是内置行式解释；宿主可通过 `setHtmlScriptEngine({ name, evaluate, locals })` 注入与项目脚本相同的完整解释器（iot-platform 在 `scada-ui/frontend/module.ts` 导入时接线）。注入后 `evaluateHtmlSymbolScript`、`htmlScriptLocalNames` 都走同一实现，`canvas-kernel` 本身仍不依赖任何业务包。

验证：`node --test studio/packages/common/components/canvas-kernel/tests/html-symbol.test.mjs`。

### 为什么模板里没有 `h()`、组件和 `@click`

模板是**保存在数据库里的资产**，由 `compileSymbolTemplate` 在浏览器、桌面、图库缩略图与 JVM 校验四处共用；它不是 `.vue` 文件，也不会交给 Vue 运行时编译器。

| 想要的能力 | 模板里的答案 | 正确入口 |
| --- | --- | --- |
| `h()` 动态创建节点 | 用 `v-if` / `v-for` + 静态标签表达 | 真需要任意 DOM/Vue 结构时写**图元插件**的 `component`（`SymbolPlugin.component`，内部可以 `h()`） |
| `@click` / `v-on` | 模板不支持，报错会指出正确入口 | 画布上**选中图元节点**，在「事件绑定」里配 `CLICK` / `DOUBLE_CLICK` / `POINTER_*` / `TIMER` + 动作（`SHOW_MESSAGE`、`SET_VARIABLE`、`HTTP_REQUEST`……） |
| `v-show` / `v-if` / `v-for` / `:attr` | 支持，编辑期编译成静态 HTML | — |
| `v-model` / `v-html` / 其它 `v-*` | 不支持，报错指出可用指令 | 值来自节点 `config` 与运行期读数；双向绑定用组件图元的 `component` |
| `<script>` | 拒绝 | `RUN_SCRIPT` 动作调用项目里已保存的脚本资产（JVM 执行） |

原因：事件属于**图元实例**（画布上的一个节点），不属于图元**定义**。同一份图元被拖到两张画面上，每个节点可以有不同的事件与目标，这些差异存在 `scene.nodes[].eventBindings`，由 `events.mjs` 的白名单协议校验、后端 `ScadaDrawingEvents.kt` 复核。把 `@click` 写进模板会把「定义」和「实例」混成一份真相源。


### 组件图元（资产只存键）

图元资产可以声明 `component: { key: 'process-value-display' }`：外观与交互由应用在构建期注册的 Vue 组件决定，资产本身只含标识符，不含源码。`validateSymbolDefinition` 校验键形状（字母开头、≤64 字符）并保证与 `template/html/svg/chart` 互斥；宿主没有注册该键时调用方回退到静态 `parts`。注册表实现在 `scada-widgets/frontend/graphics/symbol-components.mjs`（`register/resolve/list/unregisterSymbolComponents`），`canvas-kernel` 只定义契约。

### TSX 写图元插件组件

模板负责「定义持久化」，复杂交互和任意结构交给 `SymbolPlugin.component`。组件可以是 `.vue`，也可以直接写 `.tsx`：两个仓的 Vite 都已挂 `@vitejs/plugin-vue-jsx`，`tsconfig.json` 用 `"jsx": "preserve"` 交给插件编译，无需额外配置。

```tsx
// Gauge.tsx —— 图元插件的运行态组件
import { defineComponent, ref, type PropType } from 'vue'
import type { SymbolNodeView } from '@zjarlin/canvas-kernel/plugin'

export default defineComponent({
  name: 'Gauge',
  props: {
    node: { type: Object as PropType<SymbolNodeView>, required: true },
    config: { type: Object as PropType<Record<string, unknown>>, required: true }
  },
  setup(props) {
    const unit = ref(String(props.config.unit ?? 'm'))
    return () => (
      <div class="gauge">
        <span>{String(props.config.title ?? '')}</span>
        <strong>{Number(props.node.value ?? 0).toFixed(1)} {unit.value}</strong>
        <input v-model={unit.value} />
      </div>
    )
  }
})
```

挂到插件上：`symbols: [{ id, width, height, parts: [...], ports: [], component: Gauge, properties: [...] }]`。

- `h()` / JSX / `v-model` / 第三方库都能用，因为运行的是真正的 Vue 组件实例。
- 入参固定为 `node`（含 `value`、`quality`、`state`、`config`）、`config`、`data`（宿主注入的页面数据）、`editing`，外加 `onEvent` / `onRequest` 两个监听；组件 `emit('event', payload)` 由画布转成节点事件，`emit('request', …)` 上抛给宿主取数。
- 设计态默认不挂载组件；页面级控件需要所见即所得时声明 `previewComponent: true`，此时不接指针事件，选择与拖拽仍归 Leafer。
- **必须是真实 `.tsx` 文件**：虚拟模块（`load()` 返回 JSX 字符串、无扩展名）会让 esbuild 按 `ts` 解析，`jsx: preserve` 原样透传 JSX，Vite `import-analysis` 随后报 `Failed to parse source`。写到磁盘上的 `.tsx` 正常。
- 跨仓加载（studio 组件被 `ui` 的 Vite 直接引用）时，`resolve.dedupe` 需要包含 `vue`、`vue-router`、`vue-i18n` 与 Leafer 相关包，否则会出现两份 Vue。
- 编译按源码缓存；失败抛 `SymbolTemplateError`，带 `line/column/detail`。


## ComponentLayer 的 HTML-in-Canvas

`frontend/core/ComponentLayer.vue` 对构建期注册的 Vue 组件自动启用独立 drawable canvas；能力缺失、paint 超时或绘制异常时回退到普通 DOM，保留同一 Vue 实例。`renderer="dom"` 可强制 DOM；`continuous` 默认关闭，合成动画按需开启。实际绘制只发生在叠层自己的 paint 事件，不修改 Leafer 主画布。根节点同时输出 `data-renderer-mode`（请求的模式）、`data-renderer`（实际 path）与 `data-renderer-reason`；`paintStats()` 给出 count / totalMs / lastMs / avgMs，只用于诊断与验收。

可信 Vue 组件无需新增模板解释器。作者 HTML 的图元表达式与业务取值脚本保留（那是编译模型的表达力，不是安全策略）；带脚本的 HTML 图元 iframe 不设 sandbox，见上文「不设安全边界」。DOM 光栅化本身不是隔离。独立叠层不会自动进入 Leafer 的主画布导出。

[实现、验收证据与限制](../../../../docs/finished/html-in-canvas-component-layer/README.md)。消费仓库 `ui/` 下使用 `bun run test:html-in-canvas:types` 和 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a bun run test:html-in-canvas:browser`；浏览器需支持相关 API 的 headed Chrome 环境，本次验收版本为 157.0.8103.78。

## 多文件组件源码包

`frontend/template/source-package.mjs` 维护 `html.sourcePackage` 的数据校验和包内导入解析；编译属于消费方，内核不引入 Vue SFC/TypeScript 编译器。`validateSymbolDefinition` 保留校验后的文件集与入口，运行依旧消费 `html.source` 并保留现有 sandbox。
