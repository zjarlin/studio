# npm / JSX 编译恢复断点（2026-11-14）

182 SSH 已恢复，但 2026-11-14 重试仍受到磁盘 IO 阻塞。在线 pnpm 锁生成约 399 秒仅 resolved 37，已终止自身 PID 2694411；离线 `timeout 60` 重试到 resolved 39 后 exit 124，没有报缺元数据，不能归因 registry 或缓存缺失。主流程暂停新增重构建。
本文件是验收断点，不是全局完成归档。**本切片最新 26/26 模型、目标类型检查、6/6 生产浏览器已通过；完整宿主 build、Kotlin、真实页面迁移由主流程继续验收。**

## 已有证据

- 隔离目录：`/opt/symbol-npm-20261113`。UI 原有依赖以只读链接使用既有验证环境；新增编译器依赖实际安装在该隔离目录的 `compiler-host`。
- 已通过 20/20 源码包单测，包含 Node 中官方 Vue JSX 编译、外部 SFC script/template/style、模块循环、字面量动态 import、Column 隐式类型擦除、CSS 相对 import/data 图片、哈希篡改负例。
- 已通过的浏览器基线为 5/5：真实 camelcase、多文件 TS/子组件、保存重开/离线 iframe、网络失败保留草稿、Element Plus 按钮/输入/CSS 与 lodash 具名导出。
- 之后增加的“仅实际入口闭包/锁”和“无 JSX 不加载 Babel”已落盘并通过本机 `node --check` 静态检查，最新 **21/21 模型测试已通过**（2026-11-14，88.15 秒），证据 `/opt/symbol-npm-20261113/model-latest.log`。首次重跑的依赖解析失败来自 pnpm 锁尝试重写隔离 standalone 链接；恢复指向真实 compiler-host 安装后通过。
- 新的第 6 条浏览器用例验证 TSX click、原生 v-model、外部 SFC 三种块与计算样式，现已通过。官方 Babel + Vue JSX + 标准 assert 窄插件均由生产构建验证。
- 最新目标 vue-tsc 已通过（2026-11-14，exit 0，`/opt/symbol-npm-20261113/types-latest.log`）。完整宿主生产构建由主流程复验。
- 既有证据：隔离 UI 下 `artifacts/symbol-npm/{checks.json,npm-editor.png,npm-element-plus.png,compatibility.json}`。最新 `checks.json` 已是 6/6；新增 `npm-jsx.png`。本轮生产 build 12.9 秒，真实日志 `/opt/symbol-npm-20261113/browser-latest.log`。

## 本轮真实回归修复与最终证据

- Vue Router npm 工厂遗留 `__VUE_PROD_DEVTOOLS__`：编译阶段记录式替换官方 Vue flags，Options API 保持 true，其余两个生产调试 flags 为 false；不注入全局、不动作者源码。
- flags 的绑定扫描曾误把 `globalThis.xxx = ...` 当变量绑定，导致 Element Plus 常量全局探测不能转换；修为严格绑定模式并补回归，最新 22/22 模型通过（4.31 秒）。
- 无 npm 声明的 TSX 源码，预览指纹未规范化而保存会补空依赖表；两端统一 `validateSourcePackage` 后比较，继续拒绝失败或过期草稿。6/6 浏览器覆盖保存成功和网络失败保存拒绝。
- 最终目标 vue-tsc exit 0。最新截图、checks 与模型/browser日志也取回 `/tmp/symbol-npm-locks/evidence/`。

- 后续真实 Alert 的 UnoCSS `.\!w-150px` 被全局反斜杠限制误拒，已改用现有 PostCSS AST 区分选择器和资源位置；声明值与 at-rule 中的外链、转义资源、未解析 import 继续拒绝。最新 23/23 模型通过（3.89 秒），真实 Alert 30文件/95,710源码字节已编译通过，HTML 2,053,095字节。另新增LIMIT实测字节诊断测试，最新24/24模型通过（3.84秒）；真实recipient31文件/108,938源码字节输出2,318,493字节，超2MiB上限221,341字节，明确拒绝且无截断产物。

## 依赖与锁文件状态

已合入本地工作区：

- UI dependencies 与 npm 锁：`@babel/standalone: 7.29.7`、`@vue/babel-plugin-jsx: 2.0.1`。
- Studio scada-ui peers 与 pnpm 锁：同上。新增依赖图，没有删除或升级旧包节点。
- 官方 Vue JSX 插件的 `@babel/helper-module-imports` 使用 Node assert；最终方案使用标准 `assert@2.1.0`，不手写 JSX 编译器、不修改依赖源码。

assert 阶段已完成且已合入本地 manifests/锁：

- 182 `/opt/symbol-npm-20261113/ui/package-lock.json` 已由 `npm install --package-lock-only --ignore-scripts --save-exact assert@2.1.0` 生成，exit 0。
- 上述锁的本地副本：`/tmp/symbol-npm-locks/assert-package-lock.json`。静态比较：新增 23 包节点、删除 0、已有版本变化 0。
- 182 `/opt/symbol-npm-20261113/compiler-host` 已真实安装 `assert@2.1.0`，exit 0；其余两项 JSX 编译器依赖也已安装。
- 本地 UI dependency 与 Studio peer 均已增加 `assert: 2.1.0`，对应 npm/pnpm 锁均为 182 实际生成。2026-11-14 offline 重试明确缺 util 元数据；转 online 后 27 秒成功（`pnpm-lock-online.log`）。pnpm 除新增 assert 闭包外，把既有 @babel/core snapshot 的 @babel/types 从 7.29.11 重选到已存在的 7.29.14，无旧包节点删除。
- 窄插件 `jsx-vite.mjs` 与真实 `ui/vite.config.ts` 已接好：只重定向 helper-module-imports 的 assert，生产 resolve 与 Vite 8 optimizer 均覆盖。`createRequire` 相对 Studio 库，因此必须完成 Studio peer/安装，不能只靠 UI 根依赖。

以下是已完成的 Studio 锁生成步骤；以后依赖再变才重跑，不要操作共享验证目录的依赖，也不要在 Mac 安装：

```sh
cd /opt/symbol-npm-20261113/studio
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const path = 'packages/biz/scada-ui/package.json'
const manifest = JSON.parse(readFileSync(path, 'utf8'))
manifest.peerDependencies.assert = '2.1.0'
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
JS
timeout 120 nice -n 15 ionice -c 3 corepack pnpm --filter @zjarlin/scada-ui install --lockfile-only --ignore-scripts --no-frozen-lockfile
```

已取回生成的 pnpm 锁，比较变动并合并本地**最新** manifests，只增加 `assert: "2.1.0"`，保留主流程 scripts。
不要用隔离目录旧 manifest 覆盖本地主流程新增的 scripts。npm 锁用已生成副本，pnpm 锁用真实 pnpm 生成结果，不能手工拼锁或互换。
若本地依赖发生并发变化，重新基于最新 manifest 在隔离目录生成，不覆盖并发改动。

## 最终验收

最新闭包/惰性加载源码与夹具已由 `/tmp/symbol-npm-source-20261114.tar` 同步到隔离目录；后续有编辑时需再同步。模型重试中两个 Node 子进程实测 `DNl / folio_wait_bit_common`；首次重跑用时 91 秒，20/21 通过，剩余为隔离依赖链接故障；修复后的完整重跑 21/21 通过（88.15 秒）。后续避免 `ionice -c 3` 在持续 IO 下饥饿，使用 `nice -n 19 ionice -c 2 -n 7` 加 timeout。恢复后执行：

```sh
cd /opt/symbol-npm-20261113
node --test studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/*.test.mjs
cd ui
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit -p scripts/code-in-database/tsconfig.json
CHROME_EXECUTABLE=/tmp/html-in-canvas-feature-01a1cdfb/browser/chrome-linux64/chrome node scripts/verify-symbol-npm.mjs
node scripts/symbol-npm/compatibility.mjs
```

隔离目录的 `tsconfig.code-in-database.json` 已将 include 指向 `scripts/symbol-npm`，继承宿主 tsconfig。
主流程另跑真实宿主 types/build、`./studio/kotlin test -m iot-scada` 和现有全局/页面迁移验证。
JSX 用例必须是生产 build 后的浏览器真实点击与输入；Node SSR 或只检查输出字符串不能替代。
普通 Vue 用例不应加载 `jsx.mjs`/Babel；编辑器按源码包 JSX 文件或 SFC lang 才懒加载。

## 仍然真实不支持的能力

- lodash-es namespace/template 的动态模板 Function、ag-grid 的字符串表达式 Function、Avue peer 链引入上述模板能力。
- 不会静默删掉这些能力。只有精确、无变量遮蔽的 `Function("return this")()` 会规范化为 globalThis，并记录原 hash/转换记录。
- `?url`、Monaco worker、import.meta 资源定位等需明确宿主适配；不返回假 URL。
- npm 图预算 1.5 MiB、编译 HTML 2 MiB、资产 4 MiB 保持有界，不截断产物。
- 锁验证证明保存 HTML 工厂/CSS 与哈希一致，不是供应商签名，不因此信任任意 npm 代码。作者代码按任意代码执行对待（与 SFC playground 一致）：运行态 iframe 不设 sandbox、CSP 只有 `*`，边界是「谁能编辑图元」。


## 真实页面产物预算收敛（已验证）

岗位旧HTML 2,114,409字节、recipient旧HTML 2,318,493字节均超2MiB。已实现超限才动态加载既有Babel进行无mangle AST compact，保留全部注释、源码、CSS、下载锁与实际工厂hash。26/26模型通过（4.86秒），覆盖真实Vue SSR执行与compact后仍超限拒绝；页面任务最终绑定产物：岗位32文件/HTML 1,733,162字节、dict28文件/HTML 1,929,515字节，均4/4真实浏览器通过（后续真实compat/messages同步后数值）。

新增第7项production compact独立用例已通过：受控npm模块1,100,112字节触发超限回退，最终HTML1,203,269字节，实际请求compact chunk一次；先阻断chunk负例验证不能保存/没有iframe，再验证动态加载、Vue点击输入、保存重开、完整源码/许可证/锁、全断网离线交互。命令 `SYMBOL_NPM_CASE=compact CHROME_EXECUTABLE=… node scripts/verify-symbol-npm.mjs`，生产build7.7秒。证据 `ui/artifacts/symbol-npm/{checks-compact.json,compact-metrics.json,npm-compact.png}`，已取回 `/tmp/symbol-npm-locks/evidence/`。原6项先前通过，本轮只跑新增项，避免混称同轮7项。

## 2026-11-14 完整Avue生产解析器与预算更新

本节覆盖上面旧阻塞/旧预算：完整Avue失败来自未bundle的Element Plus peer链，不是Avue自身调用lodash.template。npm resolver现在只为传递包根入口补bundle及统一external，不修改具体文件、版本或裁导出。新增peer全namespace/副作用/失败负例，182 `node --test .../npm.test.mjs` 15/15通过；目标 `vue-tsc --noEmit -p scripts/code-in-database/tsconfig.json` 通过。

由完整官方依赖测量批准npm图和HTML统一3MiB（`limits.mjs`），后端资产仍4MiB。完整生产resolver fixture：Avue3.9.5、Element Plus2.14.8、icons2.3.2、全部CSS，HTML2,773,709字节；公开导出95/539/293个均存入expectedExports用于浏览器核对。未裁剪插件、组件、函数或许可证。新的3MiB compact fixture使用90000分支；旧1100000字节/2MiB用例是历史证据，不是新上限验收。

完整Avue真实CRUD离线浏览器4/4已通过：95/539/293全导出比对、插件与组件保留、Alice→Bob真实编辑保存、零外部请求和运行错误；移除Avue安装负例确实失去CRUD编辑。证据已取回 `/tmp/symbol-npm-locks/evidence/avue-audit/`。新3MiB compact生产浏览器亦已通过：模块1,980,112字节，最终HTML2,084,291字节，真实compact chunk一次；阻断chunk负例拒存/无iframe、点击输入、保存重开、完整性与全断网均通过。生产build12秒。脚本分别 `ui/scripts/symbol-npm/verify-avue.mjs` 与 `SYMBOL_NPM_CASE=compact node scripts/verify-symbol-npm.mjs`，已在182隔离目录真实执行。导出/截图插件资源等不能仅由导出表保留就宣称已验证。
