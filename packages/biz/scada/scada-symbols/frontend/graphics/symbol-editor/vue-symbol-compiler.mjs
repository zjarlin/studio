// 图元源码 → 可直接塞进 `<iframe srcdoc>` 的文档。
//
// ## 这里不做安全边界
//
// 定位与 Vue 官方的 SFC playground 一致：**「能不能跑」是唯一判据**。图元源码就是
// 平台作者自己写的前端代码，所以本文件允许 TypeScript / TSX / JSX、允许任意 npm 包、
// 允许动态 `import()`、允许 `import.meta`、允许任意 DOM 与网络。历史实现里的这些
// 限制全部移除：
// - 拒绝 `lang="ts"` / `lang="tsx"` / `lang="jsx"`；
// - 只允许从 `vue` / `echarts` 导入；
// - 拒绝动态 `import()`、拒绝 `import.meta`、拒绝额外 export。
//
// 仍然会明确报错的只有「当前运行环境根本做不到」的三件事，它们都不是安全策略：
// - `<style lang="scss|less|stylus">`：宿主没有预处理器实现；
// - SFC 块的 `src="./x.css"`：单文件图元里没有第二个文件，改用多文件源码包；
// - 产物超过 3 MiB：图元库存不下（`SOURCE_COMPILE_LIMITS`）。
//
// ## 产物形态
//
// 一个 `<div id="symbol-vue-root">` + 一段**真实 ES Module** + 一张 importmap。
//
// - Vue 的浏览器全局构建**内联**在文档里（`vue/dist/vue.runtime.global.prod.js`，
//   102 KB，远小于 3 MiB 上限）。图元因此自带运行时：编辑预览、画布运行态、
//   单独打开产物、别的宿主加载，行为完全一致。`vue` 的静态导入改写成读这份全局对象，
//   不会出现第二个 Vue（两个 Vue 会让 `reactive` 跨不过边界、组件库整块失效）。
// - `echarts` 的静态导入改写成读宿主注入的全局模块表：ECharts 有几个 MB，按需加载
//   由宿主按 `data-symbol-runtime="echarts"` 标记注入（`vueSymbolRuntimeScripts`）。
// - importmap 里 `vue` 指向一段 `data:` 形式的 ESM facade（以 `globalThis.Vue` 为底）。
//   **动态**导入、再导出、以及 CDN 上 npm 包内部的 Vue 导入，都由它解析到同一份
//   内联运行时。
// - 其余裸模块名（如 lodash-es、dayjs、element-plus）由 importmap 指向 CDN
//   （`esm.sh`，`external=vue,echarts`）。作者不用改一行代码。
// - 相对路径 / 绝对 URL / `data:` 说明符一律不动。
//
// 产物是一份**自包含文档**：除了 ECharts 与作者显式引入的 npm 包，没有任何东西要从
// 外部加载，所以「保存时能预览、运行时空白」这类问题不会因为产物路径变化而发生。
import {
  parse,
  compileScript,
  compileTemplate,
  compileStyle,
  babelParse,
  MagicString,
  walk
} from 'vue/compiler-sfc'
import * as VueNamespace from 'vue'
import { transform } from '@babel/standalone'
import vueJsx from '@vue/babel-plugin-jsx'
import { SOURCE_COMPILE_LIMITS } from '../symbol-source-package/limits.mjs'

/** 非固定依赖改写成 CDN 直链；`vue` / `echarts` 外置，避免第二份运行时。 */
const CDN_ORIGIN = 'https://esm.sh'
const EXTERNALS = 'vue,echarts'
/** 宿主注入的运行时全局名；与 `@scada-widgets/graphics/symbol-vue-runtime.mjs` 对齐。 */
const VUE_GLOBAL = 'Vue'
const ECHARTS_GLOBAL = 'echarts'
const ECHARTS_MODULES_GLOBAL = '__symbolEchartsModules'
/** 图元根节点 id：`catalog.mjs` 的 `liveVue` 判据与 `mountSourceComponent` 都认它。 */
const ROOT_ID = 'symbol-vue-root'

function fail(errors) {
  if (errors.length)
    throw new Error(errors.map((error) => error.message ?? String(error)).join('\n'))
}

/** 裸模块名（不是相对路径、不是绝对路径、不是 URL）。 */
function isBareSpecifier(specifier) {
  return (
    typeof specifier === 'string' &&
    specifier.length > 0 &&
    !/^[./]/.test(specifier) &&
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(specifier)
  )
}

function cdnUrlOf(specifier) {
  return `${CDN_ORIGIN}/${specifier}?target=es2020&external=${EXTERNALS}`
}

/* ------------------------------ 运行时 facade ------------------------------ */

/** JS 保留字：不能出现在 `export const { … } = obj` 的简写绑定里。 */
const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'await', 'implements',
  'package', 'protected', 'interface', 'private', 'public'
])

/**
 * Vue 运行时 → `data:` URL 形式的 ESM facade。
 *
 * 导出名直接从 `import * as Vue from 'vue'` 的命名空间取，所以「Vue 加了新导出、
 * 作者的 `import { useTemplateRef }` 就失效」这种事不会发生 —— 静态导入改写成读全局，
 * 动态导入走这张 facade，两条路拿到的是同一份 `globalThis.Vue`。
 */
export function vueRuntimeFacadeUrl() {
  const names = Object.keys(VueNamespace)
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'default' && name !== 'V' && !RESERVED.has(name))
    .sort()
  const code =
    `const V = globalThis.${VUE_GLOBAL};` +
    'if (!V) throw new Error("Vue 运行时未注入：宿主必须按 data-symbol-runtime 标记加载 Vue");' +
    'export default V;' +
    `export const { ${names.join(', ')} } = V;`
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`
}

/** 取宿主注入的运行时；缺了给一条能看懂的错，而不是 `undefined is not a function`。 */
function runtimeGuard(globalName, hint) {
  return `(globalThis.${globalName} ?? (() => { throw new Error(${JSON.stringify(hint)}) })())`
}

/** `echarts` / `echarts/core` → 宿主注入的全局模块表里对应的那一份。 */
function echartsTarget(specifier) {
  const modules = runtimeGuard(
    ECHARTS_MODULES_GLOBAL,
    'ECharts 运行时未注入：宿主必须按 data-symbol-runtime 标记加载 ECharts'
  )
  const fallback = runtimeGuard(ECHARTS_GLOBAL, `ECharts 运行时未注入：缺少 ${specifier}`)
  return `(${modules}[${JSON.stringify(specifier)}] ?? ${fallback})`
}

/**
 * 静态导入改写：`vue` 与 `echarts` 读宿主全局，其余说明符**原样保留**（交给 importmap）。
 *
 * 用 AST 改写而不是正则：注释、字符串、模板字面量与 `import.meta` 里的 `import`
 * 不能被误伤。`export … from` 与动态 `import()` 一律不改写 —— 直接由 importmap 解析，
 * 少一处「改写规则和 ESM 语义不一致」的地方。
 *
 * @returns {{ code: string, usesEcharts: boolean, bareSpecifiers: string[] }}
 */
export function rewriteSymbolImports(code) {
  const ast = babelParse(code, { sourceType: 'module' })
  const output = new MagicString(code)
  const bareSpecifiers = new Set()
  let usesEcharts = false

  walk(ast, {
    enter(node) {
      const isStatic =
        node.type === 'ImportDeclaration' ||
        node.type === 'ExportAllDeclaration' ||
        (node.type === 'ExportNamedDeclaration' && node.source)
      if (!isStatic) return
      const specifier = node.source?.value
      if (typeof specifier !== 'string') return

      if (node.type !== 'ImportDeclaration') {
        // 再导出（`export … from`）交给 importmap：`vue` 的 facade 有具名导出，
        // `echarts` 与第三方包走 CDN —— 都不需要在这里生成代码。
        if (isBareSpecifier(specifier) || specifier === ECHARTS_GLOBAL || specifier.startsWith(`${ECHARTS_GLOBAL}/`)) {
          bareSpecifiers.add(specifier)
          if (specifier === ECHARTS_GLOBAL || specifier.startsWith(`${ECHARTS_GLOBAL}/`)) usesEcharts = true
        }
        return
      }

      const isVue = specifier === 'vue'
      const isEcharts = specifier === ECHARTS_GLOBAL || specifier.startsWith(`${ECHARTS_GLOBAL}/`)
      if (!isVue && !isEcharts) {
        if (isBareSpecifier(specifier)) bareSpecifiers.add(specifier)
        return
      }
      if (!isVue) usesEcharts = true

      const target = isVue
        ? runtimeGuard(VUE_GLOBAL, 'Vue 运行时未注入：宿主必须按 data-symbol-runtime 标记加载 Vue')
        : echartsTarget(specifier)
      if (!node.specifiers.length) {
        // 副作用导入（只有说明符、没有绑定名）：取一次对象即可。
        output.overwrite(node.start, node.end, `void (${target});`)
        return
      }
      const lines = node.specifiers.map((item) => {
        if (item.type === 'ImportNamespaceSpecifier' || item.type === 'ImportDefaultSpecifier') {
          return `const ${item.local.name} = ${target};`
        }
        const imported = item.imported?.name ?? item.imported?.value
        return `const ${item.local.name} = ${target}[${JSON.stringify(imported)}];`
      })
      output.overwrite(node.start, node.end, lines.join('\n'))
    }
  })
  return { code: output.toString(), usesEcharts, bareSpecifiers: [...bareSpecifiers] }
}

/* -------------------------------- 编译管线 -------------------------------- */

/** 脚本语言：决定要不要过 Babel，以及先 TS 还是先 JSX。 */
function scriptLanguage(descriptor) {
  const blocks = [descriptor.script, descriptor.scriptSetup].filter(Boolean)
  const langs = blocks.map((block) => String(block.lang ?? 'js').toLowerCase())
  const ts = langs.some((lang) => lang === 'ts' || lang === 'tsx')
  const jsx = langs.some((lang) => lang === 'tsx' || lang === 'jsx')
  return { ts, jsx }
}

/**
 * TypeScript / JSX 剥离。
 *
 * `compileScript` 只做 SFC 层编译，`lang="ts"` 的类型标注会原样留在产物里
 * （`setup(__props: any)`、`ref<number>(1)`），浏览器直接语法错误。所以这里再过一遍
 * Babel：先 TS（`tsx` 用 `isTSX` 保住 JSX），再（仅当作者写了 tsx/jsx）官方 Vue JSX 插件。
 */
export function stripSymbolTypes(code, { ts, jsx }, filename = 'Symbol') {
  if (!ts && !jsx) return code
  let output = code
  if (ts) {
    output = transform(output, {
      filename: `${filename}.${jsx ? 'tsx' : 'ts'}`,
      configFile: false,
      babelrc: false,
      sourceType: 'module',
      // Babel 8 的 `preset-typescript` 删掉了 `allExtensions` / `isTSX`：JSX 识别
      // 现在只看文件扩展名（这里已经按 `jsx` 给了 `.tsx`），想强行开 JSX 只能靠
      // 语法插件或 `ignoreExtensions`。改写成默认参数后行为与旧写法一致。
      presets: [['typescript', { onlyRemoveTypeImports: false }]]
    }).code
  }
  if (jsx) {
    output = transform(output, {
      filename: `${filename}.tsx`,
      configFile: false,
      babelrc: false,
      sourceType: 'module',
      plugins: [vueJsx]
    }).code
  }
  return output
}

function inlineScript(code) {
  // HTML raw-text 结束标签即使出现在 JS 字符串内也会结束 script。
  return code.replace(/<\/script/gi, '<\\/script')
}

/**
 * 模块级报错兜底。
 *
 * 模块求值阶段抛错时 `app.config.errorHandler` 还没装上，作者只会看到一片空白。
 * 这段 classic script 在 module 之前执行，把首个未捕获错误写进根节点 ——
 * playground 里这就是「红字告诉你在第几行」，缺了等于白屏。
 */
function errorSurfaceScript() {
  return `(function () {
  var shown = false
  function show(message) {
    if (shown) return
    shown = true
    var root = document.getElementById(${JSON.stringify(ROOT_ID)})
    if (!root) return
    var label = document.createElement('pre')
    label.setAttribute('data-symbol-error', '')
    label.style.cssText = 'margin:0;padding:6px;font:12px/1.4 ui-monospace,monospace;color:#f87171;white-space:pre-wrap;overflow:auto;max-height:100%'
    label.textContent = '图元脚本出错：\\n' + message
    root.textContent = ''
    root.appendChild(label)
  }
  window.addEventListener('error', function (event) {
    var error = event.error
    var where = event.filename ? '（' + event.filename + ':' + event.lineno + '）' : ''
    show(((error && (error.stack || error.message)) || event.message || '未知错误') + where)
  })
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason
    show((reason && (reason.stack || reason.message)) || String(reason))
  })
})();`
}

/** 挂载 + 读数推送。生成的闭包只依赖注入的运行时，不引用本模块任何变量。 */
function mountScript() {
  return `;(() => {
  const root = document.getElementById(${JSON.stringify(ROOT_ID)})
  const values = ${VUE_GLOBAL}.reactive({ value: 42, quality: 'good', state: 'idle', label: '示例设备', fillFraction: 0.6 })
  const showError = (error) => {
    const message = 'Vue 运行错误：' + ((error && error.message) || error)
    if (root) root.textContent = message
    console.error(error)
  }
  try {
    const app = ${VUE_GLOBAL}.createApp({ render: () => ${VUE_GLOBAL}.h(__symbol, { ...values }) })
    app.config.errorHandler = showError
    app.mount(root ?? ${JSON.stringify(`#${ROOT_ID}`)})
  } catch (error) {
    showError(error)
  }
  if (globalThis.scada) {
    globalThis.scada.onMessage?.((message) => {
      if (!message || typeof message !== 'object') return
      Object.assign(values, message)
    })
    globalThis.scada.ready?.()
  }
})();`
}

/**
 * 内联进产物的 Vue 运行时源码。
 *
 * 必须是 `vue/dist/vue.runtime.global.prod.js` 的**原文**：那份构建会定义
 * `globalThis.Vue`。宿主用 `import runtime from '…?raw'` 取到，测试用 `readFile`
 * 取到——同一个字符串，两种取法。这里只校验形状，免得把 `undefined` 拼进产物、
 * 得到一个「能保存、打开全白」的图元。
 */
function vueRuntimeSourceOf(input) {
  const text = typeof input?.vueRuntime === 'string' ? input.vueRuntime : ''
  if (!/globalThis\.Vue\s*=|\bvar Vue\s*=/.test(text)) {
    throw new Error(
      'Vue 运行时源码缺失：compileVueSymbol 需要 vue/dist/vue.runtime.global.prod.js 的原文（入参 vueRuntime）'
    )
  }
  return text
}

/**
 * 图元源码 → iframe `srcdoc` 文档。
 *
 * @param {string} source 单文件 SFC（`js` / `ts` / `jsx` / `tsx` 脚本，原生 CSS 样式）
 * @param {{ vueRuntime?: string }} [options] 宿主注入的 Vue 全局构建原文；
 *   省略时退回 `package.json` 侧的 `vueRuntimeSource()`（Node 侧读文件），
 *   浏览器侧由调用方 `import … ?raw` 传入。
 * @returns {string} 可直接塞进 `<iframe srcdoc>` 的 HTML 片段
 */
export function compileVueSymbol(source, options) {
  const { descriptor, errors } = parse(source, { filename: 'Symbol.vue' })
  // 先给中文提示：`parse` 对「只有 <style>」的源码回的是英文
  // `At least one <template> or <script> is required`，作者看不出该怎么改。
  if (!descriptor.template && !descriptor.script && !descriptor.scriptSetup) {
    throw new Error('Vue 图元需要 <template> 或 <script>：只有样式没有结构，跑不出画面')
  }
  fail(errors)
  for (const block of [descriptor.template, descriptor.script, descriptor.scriptSetup, ...descriptor.styles].filter(Boolean)) {
    // 这两条不是安全边界：宿主确实没有实现「读包外文件」与「跑 CSS 预处理器」。
    if (block.src) {
      throw new Error(
        `Vue 图元的 <${block.type} src="${block.src}"> 无法解析：单文件图元里没有第二个文件，请改用多文件源码包`
      )
    }
    if (block.type === 'style' && block.lang && String(block.lang).toLowerCase() !== 'css') {
      throw new Error(
        `Vue 图元的样式预处理器 lang="${block.lang}" 尚未接入：请写成原生 CSS，或改用多文件源码包`
      )
    }
  }

  const id = 'data-v-symbol'
  const scoped = descriptor.styles.some((style) => style.scoped)
  const language = scriptLanguage(descriptor)
  const compiled =
    descriptor.script || descriptor.scriptSetup
      ? compileScript(descriptor, {
          id,
          genDefaultAs: '__symbol',
          inlineTemplate: true,
          isProd: true
        })
      : { content: 'const __symbol = {};', bindings: {} }
  let component = compiled.content
  if (!descriptor.scriptSetup && descriptor.template) {
    const template = compileTemplate({
      source: descriptor.template.content,
      filename: 'Symbol.vue',
      id,
      scoped,
      isProd: true,
      compilerOptions: { bindingMetadata: compiled.bindings }
    })
    fail(template.errors)
    component += `\n${template.code}\n__symbol.render = render;`
  }
  if (scoped) component += `\n__symbol.__scopeId = ${JSON.stringify(id)};`

  const styles = descriptor.styles
    .map((style) => {
      const result = compileStyle({
        source: style.content,
        filename: 'Symbol.vue',
        id,
        scoped: !!style.scoped
      })
      fail(result.errors)
      return result.code
    })
    .join('\n')

  // Babel 之后再改写导入：类型标注里的 `import type` 已经消失，剩下的都是真实导入。
  const plain = stripSymbolTypes(component, language)
  const rewritten = rewriteSymbolImports(plain)

  // importmap：动态 `import()`、`export … from` 与第三方包内部的 `import 'vue'` 都走它。
  const imports = { vue: vueRuntimeFacadeUrl() }
  for (const specifier of rewritten.bareSpecifiers) imports[specifier] = cdnUrlOf(specifier)
  const importmap = JSON.stringify({ imports })

  const moduleCode = `${rewritten.code}\n${mountScript()}`
  // 顺序不能动：Vue 运行时（定义 `globalThis.Vue`）→ 报错兜底 → importmap → module。
  // importmap 必须在**任何 module 脚本之前**，vite 与浏览器都按这个次序确认它生效。
  const document =
    `<style>#${ROOT_ID}{width:100%;height:100%}\n${styles}</style>` +
    `<div id="${ROOT_ID}"${rewritten.usesEcharts ? ` data-symbol-runtime="${ECHARTS_GLOBAL}"` : ''}></div>` +
    `<script>${inlineScript(vueRuntimeSourceOf(options))}</script>` +
    `<script>${inlineScript(errorSurfaceScript())}</script>` +
    `<script type="importmap">${inlineScript(importmap)}</script>` +
    `<script type="module">\n${inlineScript(moduleCode)}\n</script>`

  const bytes = new TextEncoder().encode(document).length
  if (bytes > SOURCE_COMPILE_LIMITS.htmlBytes) {
    throw new Error(
      `Vue 图元编译产物超过 ${SOURCE_COMPILE_LIMITS.htmlBytes / 1048576} MiB（实际 ${bytes} 字节）：` +
        '请拆小源码，或改用多文件源码包'
    )
  }
  return document
}
