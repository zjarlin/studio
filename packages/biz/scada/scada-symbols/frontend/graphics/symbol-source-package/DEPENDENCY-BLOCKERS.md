# AgGrid / Avue 动态求值阻塞核对

核对时间：2026-11-14。只读范围为既有 `finite-adaptation` 报告、编译器，以及隔离目录已安装的对应依赖。本轮没有修改实现、锁、业务源码或 CSP，没有重新下载或构建 npm 制品。

## 2026-11-14 后续生产解析器修复

已实测复现旧链：Avue 3.9.5 → Element Plus peer 根入口 → utils/functions → lodash-unified 1.0.3 → lodash-es 4.18.1 根模块 → template 的 Function。Avue显式 `/es/index.mjs` 也走同一闭包；根因不是Avue自身必须使用模板。

生产resolver现将传递的包根peer入口统一为完整bundle，并继承同一份Vue/ECharts externals；不裁导出、不改版本、不改具体chunk。这样由CDN按真实静态依赖构建完整peer闭包，避免把没有使用的lodash根模板模块单独装入运行图。新模型验证namespace/side effect保留、具体chunk不改写及missing peer拒绝；182 npm模型15/15通过。

实测完整fixture使用Avue3.9.5、Element Plus2.14.8、icons2.3.2及两份完整CSS，生产编译HTML **2,773,709字节**，保存全部公开导出Avue95、Element Plus539、icons293。统一npm/HTML上限经主流程批准为3MiB，后端4MiB不变；源码512KiB与单文件128KiB不变。编译结果不等于全部插件资源已验收，CRUD离线浏览器4/4已通过：全部公开导出逐项一致、真实编辑Alice→Bob并保存、零外部请求/运行错误、移除Avue安装负例确实无CRUD编辑能力。

证据与可重放入口：`ui/scripts/symbol-npm/avue-audit.mjs`、`avue-fixture.mjs`、`verify-avue.mjs`；182隔离目录 `/opt/symbol-npm-20261113/ui/artifacts/symbol-npm/avue-audit/` 保存源码扫描、下载URL/响应URL/SHA256、完整产物与导出表。下方“下一独立任务”属于修复前历史判断，以上新证据优先。

## 结论（修复前快照）

1. **AgGrid 32.3.9 的动态表达式服务是真实功能，不是单纯未使用根导出。** 官方函数回调可避免特定调用进入它，但不能使现有整个包通过当前静态禁令；未找到保留任意运行期 JavaScript 表达式且无需动态求值的官方配置。不能删除服务、返回空值，或把 `enableCellExpressions: false` 当成完整解决方案。
2. **不能继续断言 Avue 3.9.5 必须依赖 lodash.template 动态编译。** 已安装官方 ESM 模块使用 lodash-es 独立路径，针对其 `es/**/*.mjs` 的只读搜索未发现 `eval(...)`、`Function(...)`、lodash 根导入或 `.template(...)` 调用。历史 CDN 闭包失败与这些本地源码不一致，需要先保存并核对真实解析闭包；本轮没有重现新的 CDN 失败，不能把历史结论当作已证实的库能力限制。
3. **有限模板/表达式可在构建期转成静态函数，但这不是任意运行期字符串的通用替代。** 没有输入闭包证据时不能采用，更不能通过忽略未知表达式保持表面成功。

## 报告快照与版本

读取位置：`/opt/page-symbol-assets-20261113/output/finite-adaptation/`。

> 本节的路径、`source-<hash>` id 与产物 SHA 都是 2026-11-14 的**历史快照原文**，按「逐字归档 + SHA-256 校验」的纪律不改写。
> 其中 `runtime-crud/src/…` 对应迁移前的 `src/` 布局，今天的同一文件在 `packages/common/infra/runtime-crud/frontend/…`。

- 本次读取 `adapted-compile-report.json` 时共有 17 项：16 项编译成功，1 项因文件数超过 32 被拒；**没有 AgGrid 或 Avue 的动态求值错误**。这是并行迁移过程中的时间点快照，不是最终全量状态。
- `adapted-report.json` 中 Avue 两项仍停在宿主适配阶段：
  - `source-281110f7e07fa6d34116`，`runtime-crud/src/views/data/index.vue`：`unknown-global-component:avue-crud`、HTTP provider、route table。
  - `source-98381098b48e67dc8a14`，`runtime-crud/src/RuntimeCrud.vue`：`unknown-global-component:avue-crud`、HTTP provider。
- 因此应分别记录“适配未完成”“历史 CDN 闭包失败”“当前依赖源码存在动态求值”，不能合并为一个已复现错误。

依赖入口统一为 `/opt/page-symbol-assets-20261113/ui/node_modules`；这些包实际只读指向 `/opt/feature-progress-20261113/ui/node_modules`，本轮没有写入该共享目录。

| 包 | 已安装版本 | 关键依赖 / 入口 |
|---|---|---|
| ag-grid-vue3 | 32.3.9 | ag-grid-community 精确 32.3.9 |
| ag-grid-community | 32.3.9 | ag-charts-types 10.3.9 |
| @smallwei/avue | 3.9.5 | `main: lib/index.js`；`module: es/index.mjs` |
| lodash | 4.18.1 | Avue 声明范围 `^4.17.21` 的本次实际安装 |
| lodash-es | 4.18.1 | 同上 |

Avue 同时声明 axios `^0.21.1`、countup.js `^1.9.3`、dayjs `^1.10.4`、qrcode-generator `^2.0.4`；这不是这些传递依赖实际安装版本的断言。它的 peers 是 Element Plus、icons-vue 和 Vue。

## AgGrid：精确调用与配置边界

以下路径均相对上面的依赖入口。

- `ag-grid-vue3/dist/package/main.esm.mjs:8` 导入 `createGrid`，`:1210` 调用 `createGrid(this.$el, gridOptions, gridParams)`。
- `ag-grid-community/dist/package/main.esm.mjs:44065` 定义 `ExpressionService`。
- `:44105` 定义 `createExpressionFunction(expression)`，`:44110` 的真实调用为：

```js
const theFunction = new Function(
  "x, ctx, oldValue, newValue, value, node, data, colDef, rowIndex, api, getValue, column, columnGroup",
  functionBody
);
```

- 同文件 `:44117` 的 `createFunctionBody` 根据 `expression.indexOf("return")` 决定保留函数体还是拼接 `return ...;`，说明它接受的不仅是简单算术字段引用。
- `:44770` 把 `ExpressionService` 注册进核心 bean 集合；仅保留 `AgGridVue` 导出不等于它能被摇树移除。
- 调用点包括 header getter `:4675`、class rules `:33916`、value parser `:44277`、formatter `:44307`、setter `:44374`、filter getter `:44459`、value getter `:44478`。
- `dist/types/core/entities/colDef.d.ts:17,175,177,275,277` 明确提供 `string | ...Func`；`:444` 定义 `cellClassRules`。

**官方可用形式是函数回调。** 同一 `main.esm.mjs:44456` / `:44475` 在 `typeof valueGetter === "function"` 时直接调用；`:33915–33918` 区分字符串 class rule 与函数 rule。这能保留相应业务公式结果，但仍需证明所有进入点与更新后的列配置都使用函数。

**`enableCellExpressions` 不是总开关。** `gridOptions.d.ts:589` 仅说明允许 cell expressions，默认 false；运行时 `main.esm.mjs:44250` 只据它处理以 `=` 开头的 cell value。它不控制上面的列 getter/parser/formatter/class rule 字符串路径。设为 false 既无法清除构造器，也可能关闭真实用户能力，故不作为本任务方案。

当前编译器 `compiler.mjs:117` 检查所有 AST 调用，不依赖某次渲染是否执行；即使页面仅用回调，保留在包内的构造器仍会被拒。AST compact 只紧凑打印，不做控制流证明或删除该调用。

### 可验证但有前提的构建期路线

对**完整可枚举的现有表达式集**，可以收集字符串与参数契约，在构建期把函数体解析成静态函数，并保留按原表达式索引的分派与缓存。必须同时证明：

- 列配置、cell rules、运行期列更新、后端配置与 `=...` cell values 没有未枚举输入；未知输入不能静默忽略。
- 原来的参数名/顺序、返回值、赋值副作用、异常处理、缓存行为全部一致。
- `new Function` 的全局词法环境与非严格函数体语义不能被外层 CommonJS 的 `"use strict"` 或闭包捕获无意改变。
- 对每个真实表达式比较原实现与静态实现结果，并在 CSP 不变的浏览器中验证排序、编辑、格式化、class rules、列更新及异常。

这是一项“有完整输入闭包证据后的应用制品专门化”，**不能宣称保留 AgGrid 对任意未来字符串代码的完整通用能力**。当前允许只读的材料不足以证明该前提，因此本轮不建议直接实施。若必须保留任意运行期 JavaScript，需另立完整解释器/语义兼容工程，不能用简单表达式 parser 冒充等价实现；本轮未验证任何成熟解释器足以满足此契约。

## Avue：历史判断需要纠正

精确源码证据：

- `@smallwei/avue/package.json`：官方 ESM 入口 `es/index.mjs`。
- `es/index.mjs:1–2` 转导出 `./src/index.mjs`。
- `es/src/utils/util.mjs:4–6`：

```js
import _get from 'lodash-es/get.js';
import _set from 'lodash-es/set.js';
import _cloneDeep from 'lodash-es/cloneDeep.js';
```

- CJS 对应 `lib/src/utils/util.js:6–8` 也是 `lodash/get`、`lodash/set`、`lodash/cloneDeep` 独立入口。
- `es/src/index.mjs:196` 定义真实 install；`:239` 为每个组件执行 `app.component(component.name, component)`。完整默认安装不仅是 `avue-crud` 一个组件，不能以删注册列表或改用“近似 CRUD”声称等价。
- `es/src/utils/util.mjs:46,61,63` 提供真实 `loadScript` 并赋值 `script.src`。即使解决模板求值，仍不能承诺所有附加插件离线可用。
- `es/src/plugin/export/index.mjs:7` 读取 `window.XLSX`；`es/src/plugin/screenshot/index.mjs:10` 读取 `option.renderer || window.html2canvas`。完整功能还需真实资源/服务接入，不应删除插件或返回假成功。

只读扫描 Avue `es/**/*.mjs` 没有发现上述动态求值调用或 lodash 根导入。扫描不是对传递 npm 图或所有编码方式的完整证明；但足以推翻“Avue 自身必需调用 lodash.template”这个未经当前源码支持的结论。

Lodash 自身的动态模板是真实存在的：`lodash-es/template.js:271`（CJS 对应 `lodash/template.js:271`）执行：

```js
return Function(importsKeys, sourceURL + 'return ' + source)
  .apply(undefined, importsValues);
```

同文件 `:68` 指向官方预编译模板资料，`:275–277` 提供 `result.source` 供内联已编译模板。**仅当实际输入模板和 imports 可在构建期全部确定**时，可以保留该模板功能而把生成函数静态发出；不能给运行时未知模板返回空字符串，也不能执行不可信作者模板来完成编译。Avue 当前源码并没有证明需要这条路线。

`lodash/_root.js:7` 的 `Function('return this')()` 与模板调用不同；现有 `npm-integrity.mjs:48–51` 已对精确、无变量遮蔽的常量全局探测做记录式转换，不能扩展成任意 Function 白名单。

### 建议的下一独立任务：复现 Avue 官方 ESM 完整闭包

目标：验证 `@smallwei/avue@3.9.5/es/index.mjs` 的完整默认导出/安装功能能否在不引入 lodash 根模板的情况下离线编译；**先复现与归因，再决定解析器改动**。

建议白名单：编译器目录内独立 resolver/graph 诊断脚本与对应测试；不改 RuntimeCrud、安装器、API 桥或原业务源码。隔离182上使用既有 Vite/Rolldown，固定精确安装版本，并保留许可证、模块来源及 hash。

步骤与门槛：

1. 保存原 CDN 根入口与显式官方 ESM 子路径两种解析得到的完整 URL/import 图；若再次出现 lodash.template，记录最短父链和精确生成代码行，不能仅根据包名推断。
2. 对照已安装官方 ESM 文件的实际深路径导入。若能证明 CDN 将独立 helper 升成根命名空间，修的是解析/打包映射：保持完整 Avue 默认安装和所有真实组件/插件，只消除不被导入的 lodash 根导出。
3. 本地构建以官方 `module` 为输入，仅 external 同一份 Vue/ECharts；不得把 Avue/Element Plus 或未知功能 external 成运行期外链。原 CSS、完整 default install 与许可证都须进入验收产物。
4. 产物通过现有静态禁令与完整性校验、源码/图/HTML/资产预算；若碰预算，报告精确值，不升上限。
5. 在不含 `unsafe-eval` 的既有 iframe 中验证 install/组件注册、真实 CRUD 输入编辑、分页/筛选、axios 适配，以及已启用导出/截图等插件的真实资源通路。保留失败负例。

这项诊断可独立落地，且不会预先放弃 Avue 功能。只有第1–2步拿到归因证据后，才划定解析器实现修改范围。当前材料不足以直接承诺最终完整 Avue 将通过所有预算与能力边界。

## 可复核命令

下面只读命令使用 `rg`。本次182镜像未安装 `rg`，实际取证用了同范围 `grep -n` 与 Python 行号扫描；这里的命令可在提供 rg 的相同环境直接复核，没有因此安装工具。

```sh
deps_root=/opt/page-symbol-assets-20261113/ui/node_modules

python3 -c 'import json,pathlib; r=pathlib.Path("/opt/page-symbol-assets-20261113/ui/node_modules"); [(print(n,json.loads((r/n/"package.json").read_text())["version"])) for n in ["ag-grid-vue3","ag-grid-community","@smallwei/avue","lodash","lodash-es"]]'

rg -n 'createExpressionFunction|new Function|ExpressionService,' "$deps_root/ag-grid-community/dist/package/main.esm.mjs"
rg -n 'expressionService.evaluate|typeof valueGetter|enableCellExpressions' "$deps_root/ag-grid-community/dist/package/main.esm.mjs"
rg -n 'headerValueGetter\?:|valueGetter\?:|valueFormatter\?:|valueSetter\?:|valueParser\?:|cellClassRules\?:' "$deps_root/ag-grid-community/dist/types/core/entities/colDef.d.ts"
rg -n 'enableCellExpressions' "$deps_root/ag-grid-community/dist/types/core/entities/gridOptions.d.ts"

rg -n 'lodash-es/' "$deps_root/@smallwei/avue/es/src/utils/util.mjs"
rg -n 'const install|app.component' "$deps_root/@smallwei/avue/es/src/index.mjs"
rg -n 'loadScript|createElement|script.src' "$deps_root/@smallwei/avue/es/src/utils/util.mjs"
rg -n 'window.XLSX' "$deps_root/@smallwei/avue/es/src/plugin/export/index.mjs"
rg -n 'option.renderer|window.html2canvas' "$deps_root/@smallwei/avue/es/src/plugin/screenshot/index.mjs"
rg -n 'Function\(|precompiling|result.source' "$deps_root/lodash-es/template.js" "$deps_root/lodash/template.js"
rg -n 'Function' "$deps_root/lodash/_root.js"

# 无匹配时 rg 返回1：这是本地Avue ESM扫描结果，不是全传递图合规证明。
rg -n --glob '*.mjs' '\beval\s*\(|\bFunction\s*\(|\.template\(' "$deps_root/@smallwei/avue/es"
```
