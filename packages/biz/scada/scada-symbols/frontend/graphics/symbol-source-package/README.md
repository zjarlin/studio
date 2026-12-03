# 图元源码包

这是图元工坊的源码包校验、包内解析与编译模块，不负责存储、编辑器状态或 iframe 权限。输出继续交给既有 HTML 图元 sandbox；不在宿主执行作者模块。

```js
import { compileSourcePackage, validateSourcePackage } from './index.mjs'

const source = validateSourcePackage({
  version: 1,
  entry: 'Main.vue',
  dependencies: ['vue'],
  files: [
    { path: 'Main.vue', content: '<script setup lang="ts">import { label } from "./label"</script><template>{{ label }}</template>' },
    { path: 'label.ts', content: 'export const label: string = "设备"' }
  ]
})
const result = compileSourcePackage(source, {
  typescript,
  vueRuntime,
  previewEntry: 'Main.vue'
})
// result.html 写入既有 html.source；源码包单独保存，不能只保存编译结果。
```

`typescript` 是宿主已有 TypeScript 模块的编译 API；`vueRuntime` 是宿主固定的 `vue/dist/vue.runtime.global.prod.js?raw` 内容，不由作者输入。依赖注入避免此模块自行下载编译器或浏览器解析 Node 内置模块。宿主应按需导入编译器并通过生产浏览器验证其打包结果。

## 契约与结果

- `validateSourcePackage(unknown)` 返回标准化副本；`files` 为 `{path, content}[]`，便于显式检测重复路径。仅接受版本 1。
- `resolvePackageImport(package, importer, specifier)` 返回 `{kind: 'file'|'runtime'|'npm', id}`。明确文件名优先，省略扩展名或目录 index 只在唯一候选时成立。
- `compileSourcePackage(package, options)` 返回 `{html, entry, files, dependencies, npmLock}`。`files` 是实际编译依赖闭包，`dependencies` 是实际所需固定运行时。
- 失败抛 `SourcePackageError`，`diagnostic` 含 `code/file/message`，解析器能提供位置时附 `line/column`。编译失败不返回部分产物，调用者应保留草稿及之前可用版本。
- 允许 `.vue`、`.ts`、`.mts`（含 `.d.mts`）、`.tsx`、`.jsx`、`.html`、`.js`、`.mjs`、`.css`。入口及独立预览入口必须是包内 `.vue`。
- 允许显式声明的 `vue`、`echarts`。Vue 运行时内联；ECharts根入口与 `core/components/charts/features/renderers` 五个官方子路径共享同一注册表和实例，保留作者 `use()` 安装器。宿主按 `data-symbol-runtime="echarts"` 懒加载一份可信同源脚本，并保留 `window.echarts` 根入口兼容；未知子路径仍报错。npm 由异步编译入口下载并静态内联。

限额按 UTF-8 计算：最多 128 文件、单文件 128 KiB、源码总计 768 KiB、编译 HTML 3 MiB。它们是本模块的上界，不会覆盖后端现有资产限额；持久化接入必须使用前后端均接受的更小上界，不能截断文本。

## 组件输入与输出

图元节点的 `config.componentProps` 是独立 JSON 对象，覆盖同名的常规读数/标签输入；属性检查器提供编辑、校验、撤销和保存。宿主每次传入完整快照，删除字段恢复组件默认值。正常更新不重新创建 Vue 应用；必填参数缺失时不挂载子组件，已挂载后删除必填参数会卸载子组件并提示，补齐后重新创建。应用、iframe 与消息桥保持不变。

编译器保留 SFC 的必填类型元数据，运行时仍用生产 Vue。包装原组件时用 `__sourceProps` / `__sourceEmits` 保留其契约，不能在包装层丢失输入或事件。声明的 emits 转成既有 `CHANGE` 事件，值为 `{source:'component',event,args}`，节点身份由宿主提供；事件参数走有界 JSON 校验。

工坊的 JSON 预览参数只影响预览，不写入正式源码产物。函数 props、插槽及 `defineExpose` 方法调用尚未提供跨图元协议，不能用 JSON 参数替代这些能力。浏览器命令位于宿主 `ui/scripts/verify-source-component-{runtime,props,inputs}.mjs`；前两者分别验收真实画布参数/事件与属性编辑/历史，第三者使用原 Modbus 组件验证独立预览。

## 只读宿主路由

`host/source-route.ts` 从宿主已安装的 Vue Router 读取当前匹配路由，经 DrawingCanvas 传递 `sourceRoute/sourceRouteError`。只发送 URL 可见的 name/path/fullPath/hash/params/query，不传路由组件、守卫、meta或认证对象。无路由或快照无效时报告不可用，普通图元仍可运行。

源码包装入口嵌入 `host/source-route.mjs` 的 `installSourceRouteProvider(app, scada)`，通过真实 `routeLocationKey` 提供只读响应式对象；以返回的 `ready` 阻止原页面提前setup，以 `viewKey` 在name/path变化时重建叶组件，query/hash更新不换实例。该包装分支不得再安装空memory router。销毁包装时调用dispose；现有scada.onMessage监听随iframe回收，dispose先使监听失活。

此能力只覆盖只读useRoute。push/replace/resolve、RouterLink与路由守卫仍需独立宿主协议，不得因只读成功而解除阻塞。原字典data页加真实web-history宿主router的验证见 `ui/scripts/verify-source-route.mjs`。

## 第一阶段边界

支持静态相对导入、具名/默认/命名空间导入、模块重导出、Vue SFC 的 JS/TS、模板、scoped CSS，以及 JS 副作用导入 CSS。每个模块变为静态函数工厂，生成代码无 eval、Function 或动态脚本加载。

循环模块通过静态 CommonJS 工厂缓存加载；支持字符串字面量动态 import 的惰性 Promise 加载，
变量 import、带导入选项的 import 仍拒绝。SFC script/template/style src 只读取源码包内文件，
脚本保持自己的相对导入基准，模板支持 `.html`。明确拒绝 CommonJS 作者模块、未声明裸包/URL/应用别名、
路径穿越、CSS Modules 和预处理语言。npm CSS 的无条件相对 `@import` 在编译期闭合；
CSS 允许内嵌 data 图片，外部资源 URL 与转义资源路径仍拒绝。没有通用二进制资源或跨资产版本引用；声明文件可保存在包内，Vue 类型宏通过只读虚拟 fs 解析。TypeScript 只做语法转换和转换诊断，不提供完整语义类型检查。

编译校验不是 JavaScript 安全沙箱：作者代码仍可使用浏览器语法和全局对象，必须留在已有受限 iframe / CSP 中，不能挪到宿主执行。此模块不创建 iframe、不改 sandbox/CSP、不注入宿主服务。

## 验收

仅在 182 TeamCity 构建机执行：

```bash
node --test studio/packages/biz/scada-symbols/tests/*.test.mjs
```

用例执行生成脚本，再用真实 Vue SSR 渲染入口与子组件，验证 TS/JS 模块结果、输入更新、重导出与 raw-text 转义；负样本覆盖路径、依赖、循环、编译诊断与限额。执行脚本的 Node VM 仅存在于测试，不进入浏览器编译模块，也不作为安全隔离实现。

2026-11-13 已在 182 通过源码包 7/7 测试；工坊生产浏览器夹具 5/5、目标类型检查通过，日志见 `studio/docs/features/code-in-database/README.md`。浏览器夹具使用内存保存；真实 HTTP 持久化与原生 canvas 绘制仍属于后续集成。

## 精确版本 npm 编译

源码包增加可选字段 `npmDependencies: Record<string, string>`，例如 `{ "camelcase": "8.0.0" }`。
键为 npm 包根名（支持 scope），值为精确 stable/prerelease 版本；不接受范围、tag、URL 或路径。
在图元工坊，聚焦 npm 包名框可选常用库，也可以输入其他包。版本留空或填 `*` / `latest` 时，
点击添加会向 npm 查询最新发布版本，并将查到的具体版本写入源码包；也可直接填写精确版本。
`import 'package/subpath'` 使用已声明包根的版本；Vue、`@vue/*` 与 ECharts 不允许覆盖宿主单例。
旧包不必增加此字段，同步 `compileSourcePackage` 仍可编译无 npm 的源码包。

```js
const result = await compileSourcePackageWithNpm(source, { typescript, vueRuntime })
// result.html 和 source 同时保存；不要只保存 npmDependencies 或 npmLock。
```

默认 resolver 在编译期通过 esm.sh 的 bundle / external=vue,echarts / target=es2020 解析依赖，
只从当前入口递归收集运行闭包；先编译 Vue 模板、再擦除 TypeScript 类型，避免把仅类型使用的 Column 当 npm 导出。递归收齐静态/字面量惰性模块与 CSS，执行静态语法检查，再转为函数工厂。
不会在宿主 import/执行下载内容。CSS 允许内嵌图片 data URL 与本地标识引用；未解析的 `@import`、外部 `url()` 与转义资源路径明确报错。
不支持 Node-only 包、变量动态 import、eval、真正动态 Function、未闭合裸传递依赖及 import.meta 资源定位。
构建期 `if (import.meta.hot) { ... }` 会在沙箱编译时整体移除；带 `else` 或其它 `import.meta` 用法明确失败，
避免 classic script 保存后才在浏览器解析阶段报错。
唯一 npm AST 适配是立即调用的 `Function("return this")()`（也支持 `new Function` 后立即调用）：
单字符串参数只能是 `return this` 与可选分号，调用不能带参数，模块不能遮蔽 `Function/globalThis`，
匹配后改为 `globalThis`。作者源码不做此转换。保留 `originalSha256`、转换后 `sha256` 以及每个转换的原文/区间。

依赖里的官方 Vue 构建常量也在编译期处理：`__VUE_OPTIONS_API__ = true`、`__VUE_PROD_DEVTOOLS__ = false`、`__VUE_PROD_HYDRATION_MISMATCH_DETAILS__ = false`。只转换没有同名绑定的引用，字符串、属性名、作者源码保持原样；每次替换写入 `vue-production-define` 转换记录，不向 iframe 添加伪造全局。
其它动态执行分支即使预计不走也会拒绝，尤其 lodash.template、ag-grid 字符串表达式编译器。

`npmResolver(url): Promise<{code, url?}>` 可由宿主注入以接企业制品源；同时用 `npmOrigin` 声明来源。
`createNpmResolver({fetch, origin})` 提供带超时和字节检查的下载器。默认下载缓存有界为 128 项。
一个 npm 图最多 128 个下载、总 UTF-8 3 MiB；最终 HTML 最多 3 MiB，超过即整体失败，不截断。
每个下载的 `{id,url,sha256,originalSha256,bytes,transforms}` 作为 `npmLock` 返回并写入 HTML 的 `__npmLock`；
异步编译还计算 `embeddedSha256`（实际内联 CommonJS 工厂体，包括 HTML raw-text 转义），CSS 模块附
`embeddedStyleSha256`（实际内联样式区）。`verifyCompiledNpmIntegrity(html)` 只读解析保存/重开的 HTML，
核验模块数、每个工厂与 CSS；代码篡改、哈希篡改、CSS 篡改和条目删除都有负例。
这些是内容一致性证据，不是签名或供应商可信证明；不因此放宽 sandbox/CSP。
它记录**已保存产物**的确切输入，静态工厂本身也保存在 HTML。运行期不访问 npm 源。
再次编译会重新解析（同一编辑器会话可命中缓存），没有声称声明本身能锁定未来 CDN 构建或传递版本。

工坊通过异步解析生成预览和正式入口两份产物；同步保存只接受与当前源码完全一致的已成功正式产物。
解析失败保留草稿及上次成功预览，不能把旧产物当成新版本保存。版本输入和移除入口由同一源码包状态驱动。

运行证据命令（182，仓库 ui 目录）：

```sh
CHROME_EXECUTABLE=/path/to/chrome node scripts/verify-symbol-npm.mjs
node scripts/symbol-npm/compatibility.mjs
```

兼容矩阵是宿主实际已装版本的真实下载+静态编译结果，位于 `artifacts/symbol-npm/compatibility.json`；
静态编译成功不代表组件运行、权限/API、CSS 资源或 Canvas 集成验收完成。现有所有宿主页面迁移仍需逐包逐页验收。

静态具名导出会通过 CDN 的 `exports` 参数请求摇树。lodash-es 的根包仍保留 template，
因此对该包的具名导出建立引用真实同名 `.js` 模块的静态 barrel（别名保持原导出名）；
barrel 的锁 URL 标记为 `generated:lodash-es@版本/named-exports`，不会伪造任何运行实现。
namespace/default/template 不会被伪装成可用；生成 barrel 仍接受嵌入哈希核验。
Vue 宏只可通过编译器虚拟 fs 读取源码包内文件，类型导入由 TS 擦除，不下载类型依赖，不访问宿主文件系统。

2026-11-13 / 182 隔离目录 `/opt/symbol-npm-20261113`，宿主依赖兼容扫描（静态编译结果，不替代组件浏览器验收）：

| 依赖（已装精确版本） | 下载/静态编译 | 明确边界 |
| --- | --- | --- |
| dayjs 1.11.23 | 通过 | 未单独验收运行 |
| axios 1.9.0 | 通过 | iframe 不得直接发业务网络请求，仍需宿主消息桥 |
| @vueuse/core 10.11.1 | 通过 | 涉及浏览器权限的 composable 仍逐项验收 |
| @element-plus/icons-vue 2.3.1 | 通过 | 未单独验收运行 |
| vue-router 4.4.5 | 通过 | sandbox 无同源权限，不能直接复用宿主路由上下文 |
| vue-i18n 9.10.2 | 通过 | 运行时模板/消息编译能力未验收 |
| leafer-ui 2.3.1 | 通过 | 未单独验收嵌套 Canvas 生命周期 |
| three 0.186.1 | 通过 | 未验收 WebGL/资源加载 |
| lodash-es 4.18.1 具名 camelCase/debounce | 通过 | 真实子模块静态 barrel；camelCase 另有浏览器交互证据 |
| lodash-es 4.18.1 namespace | 拒绝 | 全局探测已规范化，但 template 的动态编译仍拒绝 |
| element-plus 2.14.6 | 通过 | namespace 根包约 1.47 MB；具名按钮/输入/表格及按钮 CSS 约 1.46 MB（这里不含真实 Vue runtime） |
| Element Plus ElButton/ElInput + base/button/input CSS | 浏览器通过 | 真实点击、输入、按钮颜色、保存后工厂/CSS 锁校验 |
| ag-grid-vue3 32.3.9 | 拒绝 | CDN 产物含动态执行调用 |
| @smallwei/avue 3.9.5 | 完整生产编译、离线浏览器4/4通过 | peer 根入口统一 bundle/external，保留所有组件、插件、导出和CSS |

这张表不是“全部页面已可迁移”的声明。被拒绝的成熟依赖需后续通过安全的预编译 browser 制品、
按需子路径或宿主适配解决；不以纯函数小包验收代替原 UI 依赖覆盖。


## 浏览器 Vue JSX 编译器接入

宿主安装精确版本 `@babel/standalone@7.29.7`、`@vue/babel-plugin-jsx@2.0.1`、`assert@2.1.0`；
库声明 peer，依赖统一由仓库根 `bun.lock` 解析，不再有「宿主 npm 锁 + Studio pnpm 锁」两套。
TypeScript 先擦除 TSX 类型并保留 JSX，再交给官方 Vue JSX 插件处理事件、slots、v-model；
不能用字符串替换或 JSX→普通字符串代替此过程。源码包支持 `.tsx`、`.jsx`，普通 script 的 render SFC 可不带 template。

```ts
// vite.config.ts：构建和 Vite 8 依赖优化器都接上同一个窄适配。
import { sourcePackageJsxCompiler } from '../studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/jsx-vite.mjs'
plugins: [sourcePackageJsxCompiler(), vue()]
```

该插件只把 `@babel/helper-module-imports` 对 Node `assert` 的引用接到标准浏览器 assert 包，
不全局模拟 Node API、不修改任何依赖源码、不影响作者 sandbox。宿主真实配置已接入；
不能仅给测试夹具加 alias 后宣称产品可用。

```js
// 编辑器按需加载；Node 批编译也可注入现有 @babel/core + 同一官方 Vue JSX 插件。
const { transformVueJsx } = await import('./jsx.mjs')
const output = await compileSourcePackageWithNpm(source, { typescript, vueRuntime, jsxTransform: transformVueJsx })
```

不需要 JSX 的调用者仍无需加载 Babel。浏览器验收脚本包含 TSX 点击 handler、原生 input v-model、
SFC 外部三种块与计算样式；最新通过状态以该次 `artifacts/symbol-npm/checks.json` 为准。
`?url`、worker 与 import.meta 资源定位并非 JS 模块；ECharts 可信 runtime URL、Monaco worker 等需明确宿主适配，不能返回假 URL。

当前交付断点见 [RESUME.md](./RESUME.md)：assert 双锁已接入，最新模型 26/26、目标类型检查、生产浏览器原 6/6 与新增 compact 专用用例均通过；完整宿主 build、Kotlin 和真实页面迁移仍由主流程验收，不得以本切片代替全局完成证据。


## 超限产物的 AST 紧凑输出

异步编译先按原路径生成完整 HTML；只有实测超过 3 MiB（包含最终完整性锁）才懒加载已有 `@babel/standalone`，重新生成 CommonJS 工厂。使用官方 codegen 的 `compact: true, comments: true`，无转换插件、无变量改名、无摇树；全部注释（含 license）保留，CSS 与原始 sourcePackage 不变。普通小 Vue 包不会因这条路径加载 Babel。

紧凑工厂的锁记录 `emission: "babel-compact-commonjs"`，原始下载/规范化 SHA256 保持不变，`embeddedSha256` 按实际工厂重新计算。仍超过 3 MiB 则报告实际字节并拒绝；不会截断或提高上限。同步兼容API维持原来的明确超限行为，异步API负责有界回退。

2026-11-14 新3MiB预算复验：npm模型15/15、目标vue-tsc通过；完整Avue3.9.5+Element Plus2.14.8+icons2.3.2+完整CSS的生产HTML2,773,709字节，全部95/539/293导出逐项一致，CRUD编辑保存与删注册负例4/4通过，离线零请求。compact新用例模块1,980,112字节→HTML2,084,291字节，生产动态chunk一次，阻断负例/输入/保存重开/离线均通过。证据见RESUME；导出与截图插件保留不等于其外部资源功能已全部验收。


### 显式npm版本覆盖与CDN来源

`npmDependencies`仍是唯一版本声明。生产解析器将其中已校验的精确版本按包名排序，编码到每个CDN bundle入口的`deps`参数；Vue/ECharts宿主单例不进入覆盖项。不猜未声明传递版本，普通包、子路径、传递peer与编辑器/批编译使用同一策略。

esm.sh在带`deps`时可能把peer写成`/<package>@<version>/X-…/es2020/<package-basename>.mjs`未打包根入口。仅对**跨包且与显式声明同版本的同名根入口**重新请求完整bundle；同包实现文件、嵌套子路径和真实chunk保持原地址。保留完整peer导出/副作用；包自身入口不会被重定向回自己。

`NpmLockEntry.requestedUrl?: string`记录当前实际下载请求；`url`保留解析器返回的响应地址，`originalSha256`记录原下载文本，`sha256`与`embeddedSha256`继续分别验证规范化源码/嵌入工厂。旧锁及合成的lodash转导出模块没有下载请求，允许没有`requestedUrl`。

2026-11-14模型：npm18项及RuntimeCrud适配3项，共21/21通过。原RuntimeCrud默认生产编译完整闭包HTML2,995,330字节/16下载，来源中Element Plus仅2.14.6、icons仅2.3.1，无2.14.8/2.3.2；其它显式版本Avue3.9.5、axios1.9.0、Sortable1.15.6、vue-i18n9.10.2原样保留。真实业务浏览器结果单独记录，不用编译成功代替交互验收。
