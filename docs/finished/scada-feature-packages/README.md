# SCADA 组态按功能拆包

**状态：已提交并推送到分支 `codex/scada-feature-packages`（最近一次验收提交 Studio `aa630cd7`，宿主 `73779e8`），静态门禁在本机全绿；2026-11-17 在 182 上跑通 `npm test`（591/591）、
`test:scada:model`（441/441）、`test:catalog`（40/40）、`verify:page-catalog`（211 条）、`typecheck`、`lint` 与 `build`，
浏览器验收 `verify-scada-feature-packages.mjs` **15/15 PASS**（`VERIFY_EXIT=0`），`--self-test` 也确认真实变红。
仍是「已验收、已推送、未部署」，不得对外宣称已发布可用。**

负责人：画布（`@owner-canvas`）。规格：[scada-feature-packages.feature](./scada-feature-packages.feature)。

范围：把 `studio/packages/biz/scada/scada-ui`（拆包当时是 `packages/biz/scada-ui`）由一个包拆成 12 个功能包，让「装哪一个」成为独立决定 ——
只装 `@zjarlin/scada-runtime` 就是一套运行态，只装 `@zjarlin/scada-editor` + `@zjarlin/scada-kernel`
就是可嵌入的画面编辑器，装 `@zjarlin/scada-ui` 仍是完整组态（它只做装配，peer 依赖其余 11 个）。
包内组件路径、后端菜单 `component`、页面 URL 与 `v-meta` 锚点逐字未变。

不做：不新增或删除任何菜单页面，不改图纸数据结构与图元协议，不改后端求值器（Kotlin 侧只共享同一份
运行时脚本源码），不做跨包「可选能力」的动态插件市场，也不把这次拆分当成 `scada-ui` 内部模块化
（`scada-ui-modularization` 主题的可达性基线仍然有效，已归档到 [finished/scada-ui-modularization](../../finished/scada-ui-modularization/README.md)）。

## 12 个包与职责

依赖方向只允许向下：`scada-kernel`（纯模型/协议）← `scada-host`（宿主端口/取数）← 各功能包 ← `scada-ui`（装配壳）。
`scada-editor` 向下用 `scada-symbols` / `scada-fbd` / `scada-cad` / `scada-widgets` / `scada-agent`；
`scada-agent` 向下用 `scada-3d` / `scada-cad` / `scada-kernel`；`scada-runtime` 向下用
`scada-editor` / `scada-host` / `scada-kernel` / `scada-symbols` / `scada-widgets`。

| 包名 | 目录 | 职责 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `biz/scada-kernel` | 场景模型、图元目录与纯协议；零 Vue、零 HTTP、零路由 |
| `@zjarlin/scada-host` | `biz/scada-host` | 宿主端口、请求客户端、资产取数与发布页 API |
| `@zjarlin/scada-widgets` | `biz/scada-widgets` | 图元插件（仪表、控件、表单、图表、导航、弹窗、告警卡） |
| `@zjarlin/scada-symbols` | `biz/scada-symbols` | 图元作者、图元库与资产历史 |
| `@zjarlin/scada-fbd` | `biz/scada-fbd` | 功能块图引擎与呈现 |
| `@zjarlin/scada-cad` | `biz/scada-cad` | CAD（DWG/DXF）导入与预览 |
| `@zjarlin/scada-editor` | `biz/scada-editor` | 画面编辑器：画布、工具条、选择检查器、属性/事件/动作面板 |
| `@zjarlin/scada-agent` | `biz/scada-agent` | 画布 AI 助手工具编排（模型调用复用 `@zjarlin/system-agent-ui/components/page-agent`） |
| `@zjarlin/scada-3d` | `biz/scada-3d` | 文字生成三维场景：工业 DSL 编译与 three.js 视口 |
| `@zjarlin/scada-flow` | `biz/scada-flow` | 流程画布 |
| `@zjarlin/scada-runtime` | `biz/scada-runtime` | 图纸运行器、发布页与变量运行能力 |
| `@zjarlin/scada-ui` | `biz/scada-ui` | 装配壳：工作台、发布对话框、模块入口、页面符号适配 |

图元口径：**254 个内置图元的定义已从代码迁到数据库**（2026-11-17）。几何的事实源是
`packages/common/components/canvas-kernel/frontend/catalog/fixtures/industrial-symbols.json`，由 `scripts/scada-symbols/build-seed-migrations.mjs`
生成 iot-scada 的 PostgreSQL + SQLite 两份迁移 `V20261117_010000__seed_industrial_symbols.sql`，
种入 `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），运行时由宿主读库后按 `catalog` 注入；
`catalog.mjs` 只剩协议（分类/状态常量、`validateSymbolDefinition`、`findSymbol`），不含任何几何。
254 个图元仍是 6 类（machines 34 / valves 38 / vessels 26 / treatment 64 / instruments 48 / pipes 44），
`validateSymbolDefinition` 对种子里四批共 578 条（批 1 254 / 批 2 108 / 批 3 108 / 批 4 108）全通过、code 唯一。
`scada-3d/frontend/graphics/three-bridge/bridge.mjs` 的 `SYMBOL_EQUIPMENT_TYPES` 有 **165 条**映射（159 条与目录同名 + 6 条族名别名），逐个都能在目录里找到同名图元。

第十六轮把图元库从 242 扩到 254（+12，无删除、无改名、无 code 复用）：7 条声明了 3D 设备族
（`steam-boiler` / `hypochlorite-generator` → `tank`，`plate-heat-exchanger` → `heat-exchanger`，
`sludge-paste-pump` → `pump`，`vacuum-filter` / `disc-filter` / `condensate-polisher` → `filter`）；
5 条按既有口径不声明族（3 个仪表 `ultrasonic-flowmeter` / `chlorine-leak-detector` / `water-sampler`
+ 2 个管件 `pipe-pulsation-damper` / `pipe-spring-support`）—— 族里没有「仪表」这一档，
管件本身就是管线，硬塞进某个设备族等于凭空造设备。借族的 6 条同时进 `APPROXIMATED_SYMBOLS`
（`steam-boiler` / `plate-heat-exchanger` / `sludge-paste-pump` / `vacuum-filter` / `disc-filter` /
`hypochlorite-generator`），转换报告会逐台写明「暂用 X 设备族近似表达」；`condensate-polisher`
的 `filter` 族本身就是对的（罐体 + 树脂层），不进近似集 —— 否则每条混床都白带一条噪声告警。

口径验收（仓库根，本机可跑）：

```bash
node --test studio/packages/common/components/canvas-kernel/tests/catalog.test.mjs            # 13/13
node --test studio/packages/biz/scada-3d/tests/bridge.test.mjs       # 19/19
```

254 图元树在 182 上的整链证据（`/root/ci/wt-scada-split-20261117/build`，串行，日志号 108–115）：

| 命令 | 结果 | 日志 |
|---|---|---|
| `node --import ./scripts/scada/register-dependencies.mjs --test …/catalog.test.mjs` | 13/13 | `108-catalog-254.log` |
| 同上，`…/bridge.test.mjs` | 19/19 | `109-bridge-254.log` |
| `node studio/scripts/feature-package-check/cli.mjs` | EXIT=0（83 条脚本 / 10 条带加载器） | `110-feature-check-254.log` |
| `npm run test:catalog` | 40/40 | `111-test-catalog-254.log` |
| `npm test` | **592/592**，0 fail / 0 skip（242 树上是 591，+1 即本轮新增用例） | `112-npm-test-254.log` |
| `npm run build` | EXIT=0，**5372 modules**，`dist/menu-catalog.json` 99.86 kB，`built in 2m 28s` | `113-build-254.log` |
| `npm run verify:page-catalog -- --built` | EXIT=0，211 条，`dist` 与工作树逐字节一致 | `114-page-catalog-254.log` |
| `npm run test:scada-packages:browser` | **15/15 PASS**，`VERIFY_EXIT=0` | `115-verify-scada-254.log` |

两个 canonical 陷阱记在这里，省下一次重复排查：
① 在 182 上跑 `bridge.test.mjs` **必须带 `--import ./scripts/scada/register-dependencies.mjs`**
（`bridge.mjs` 引 `@scada-kernel/protocol/…`，裸 `node --test` 直接 `ERR_MODULE_NOT_FOUND`，
且报错点在 bridge.mjs 而不是测试文件，容易被误读成「新用例写坏了」）；
② 该目录没有 `.git`，同步只能 scp；本轮五个文件在 182 与已提交版本 md5 逐字节一致后才开跑。

`bridge.test.mjs` 的 `noFamily` 期望表同步扩到 5 条新增，另加一条用例直接跑转换：
7 条有族的必须真转出「声明的那一族」（不是只断言 catalog 里写了字段），5 条无族的必须照旧
落到 `no supported equipment` 而不是从图纸上静默消失，同时验证 `equipmentOverrides` 逃生口仍在。

规模口径：`文件数` 是 `src` 下全部文件；`行数` 只算源码扩展名（`.vue/.ts/.tsx/.mjs/.mts`）。

```bash
cd studio/packages/biz
for d in scada-*; do
  all=$(find "$d/src" -type f | wc -l)
  code=$(find "$d/src" -type f \( -name '*.vue' -o -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.mts' \) -exec cat {} + | wc -l)
  echo "$d files=$all code_lines=$code"
done
```

当前输出：`scada-kernel 60/7095`、`scada-host 24/3139`、`scada-widgets 77/16397`、
`scada-symbols 80/7834`、`scada-fbd 12/837`、`scada-cad 12/401`、`scada-editor 47/8868`、
`scada-agent 4/749`、`scada-3d 23/2801`、`scada-flow 2/827`、`scada-runtime 25/6254`、
`scada-ui 37/7372`（`文件数/源码行数`）。

## 页面归属（6 个菜单页面，component 与 URL 逐字未变）

页面的 `component` 由页面目录（`frontend/views/`，历史布局是 `src/views/`）之后的文件位置推导，所以「页面在哪个包」只由目录位置决定；
URL 仍由后端 `system_menu` 下发（目录 `/scada` 由 `scada/screen/index.vue` 的 `parent: '/scada'` 钉住），
本轮没有改任何一条 `component` 或 `path`。

| 页面 component | 所属包 | 锚点里除 `parentName` + `name` 之外还写了什么 |
| --- | --- | --- |
| `scada/home/index` | `scada-runtime` | `path`、`permission`、`keepAlive:false` |
| `scada/profile/index` | `scada-runtime` | `path`、`permission`、`keepAlive:false` |
| `scada/published/index` | `scada-runtime` | `hidden:true`、`keepAlive:false` |
| `scada/symbols/index` | `scada-symbols` | `permission`、`keepAlive:false` |
| `scada/text-to-3d/index` | `scada-3d` | 无（纯推导） |
| `scada/screen/index` | `scada-ui` | `parent: '/scada'`（钉目录）、`keepAlive:false` |

`v-meta` 锚点共 6 处（`grep -rn 'v-meta=' studio/packages/biz/scada-*`），分别落在 `scada-ui` 1 /
`scada-runtime` 3 / `scada-symbols` 1 / `scada-3d` 1；`path` / `hidden` / `permission` / `keepAlive`
都写在各自锚点上——源码是唯一事实源，没有旁路配置表。

四个 `pages.ts`（`scada-ui` / `scada-runtime` / `scada-symbols` / `scada-3d`）都是一行
`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')`；其余 8 个包没有 `pages.ts`，
装上也只作为能力库被 import，不参与菜单发现。

## 拼装口径

- 装 `@zjarlin/scada-ui` = 完整组态（画面编辑、图元作者、运行态、流程、FBD、CAD、三维）。装配壳自身不再实现其中任何一种。
- 只装 `@zjarlin/scada-runtime` = 运行态 + 发布页 + 首页/个人中心/已发布页面，不含画布编辑器与属性面板。
- 只装 `@zjarlin/scada-editor` + `@zjarlin/scada-kernel` = 可嵌入的画面编辑器，不带工作台、发布对话框与运行器。
- 图元实例、图元编码与图纸数据格式在所有组合下相同，换装哪个包都不触发数据迁移。

## 新增门禁：包级边界

`studio/scripts/feature-package-check/boundaries.mjs`，由 `cli.mjs` 的第十条调用，五条规则：

1. 包清单契约：`private: true`、`type: module`、`version`、中文 `description`、`exports` 含 `.` 与 `./<源码半边>/*`（本仓是 `./frontend/*`，纯后端包是 `./backend/*`）
   且每个目标文件真实存在、只写 `peerDependencies`、`@zjarlin/*` 依赖必须是 `workspace:*`；
2. 跨包不得写相对路径；
3. 跨包不得伸手进别人 `frontend/*` / `backend/*`（历史布局 `src/*` 同样不许；只能走包导出）；
4. 包级依赖不得成环（Tarjan；平台包也进图，能抓「功能包 → 平台包 → 功能包」的间接环）；
5. 模板/样式引用必须解析到真实文件：`.vue` 的 `<style src>` / `<script src>` / `<template src>` 与 `.css`
   的 `@import` 与 JS import 走同一套解析与同一条报错（`vite:vue` 会在构建期真的读这个路径，缺文件即 `ENOENT`，
   而 `vue-tsc` 看不见）。这条是 182 首次构建炸出来的漏网项，见「已知边界与残留」。

测试：`studio/scripts/feature-package-check/tests/boundaries.test.mjs`，29 条用例（含 7 条模板/样式引用夹具，
其中一条覆盖「悬空 `<style src>` 必须报红」的负样本）。

## 新增门禁：宿主验收脚本的别名加载器

`studio/scripts/feature-package-check/host-scripts.mjs`，由 `cli.mjs` 的第十一条调用。

拆包后 studio 源码一律按浅别名互引（`@canvas-kernel/*` / `@scada-*`），这些不是 npm 包名，只有 Vite 与
`tsc` 认识。宿主 `ui/scripts/verify-*.mjs` 里有一半是裸 `node`，一进 studio 模块就
`ERR_MODULE_NOT_FOUND: Cannot find package '@canvas-kernel/template'`；CI 是 `set -eu`，
一条红就中断后面所有步骤。这类报错很像「环境没装依赖」，实际是脚本入口少了 `--import`：

```bash
node --import ./scripts/scada/register-dependencies.mjs scripts/verify-xxx.mjs
```

判据是纯静态的，与 Node 实际加载顺序一致：

1. 从 `ui/package.json` 的每条 script 里取出所有会在裸 `node` 下执行的 `.mjs` 入口
   （按 `&&` / `;` / `|` 切段，跳过 `--import` / `-r` / `--loader` 的值——加载器自己也是 `.mjs`，
   当成入口会让「已带加载器」的脚本反判成缺加载器）；
2. 从入口出发，**只沿相对 import** 走传递闭包（裸包名由各包自己的 `node_modules` 提供，与别名无关）；
3. 闭包内任一处出现 `studio/` 前缀的别名，该 script 就必须带加载器；
4. 入口文件不存在单独报「文件不存在」，不混进缺加载器的文案。

现状：`checked=83`、`guarded=10`、`problems=0` —— 10 条正是手工修过的那 10 条，零误报零漏报。
负样本：删掉任意 1 条加载器 → `EXIT=1` 且文案点名 script / 入口 / 命中文件 / 具体别名；
10 条全删 → 10 条全部点名。

182 真实树复跑（`/root/ci/wt-scada-split-20261117/build`，2026-11-17）：

| 命令 | 结果 |
|---|---|
| `node studio/scripts/feature-package-check/cli.mjs` | `CLI_EXIT=0`，末句「宿主 83 条验收脚本里 10 条按源码别名解析，全部带别名加载器」 |
| `node --test studio/scripts/feature-package-check/tests/host-scripts.test.mjs` | `9/9` pass，`TEST_EXIT=0` |

日志：`logs/106-feature-check.log`、`logs/107-host-scripts-test.log`。
本机（Mac）与 182 的结论同数 —— 这条门禁只读文件、不依赖 `node_modules`，所以两边应当一致，
不一致就说明检出不同。

三处真实误报边界已经用夹具钉住（`host-scripts.test.mjs`，9 条）：

- `aliases.mjs` 的说明注释里写着 `import ... from '<某个浅别名>'` 当例子 → 注释不是引用。
  `test:scada-packages:browser` 就是这样被误报的（当时的例子是 `@page-agent`，该别名已随页面助手并入
  `system-agent` 而退役，夹具现在改用仍然存在的别名）；
- 字符串里的 `https://` 不能被当成行注释起点，否则会吞掉其后的真实 import；
- 相对 import 解析不到真实文件的，记入 `unresolved` 取证清单（真实树上 5 条，全部是验收脚本里
  夹具字符串内部的 `./Child.vue` / `./message` 之类）。**不算命中，也不静默当成「没有依赖」** ——
  这条是写门禁时自己的夹具踩出来的：把三层目录写成两级 `../../`，闭包断在半路，断言照样全绿。

> 顺带说明：手写 Vite config 的 2 条脚本还有第二处要补，即 `resolve.alias` 铺 `...studioAliases()`。
> 那是运行期解析，静态闭包看不见，由 `ui/scripts/verify-scada-feature-packages.mjs` 在 182 上按产物断言。

## 与 Kotlin 共用的运行时脚本

`@zjarlin/scada-evaluator/assets.mjs` 和 `@zjarlin/scada-evaluator/script.mjs` 是同一个包
`packages/biz/scada/scada-evaluator/` 里的实际实现（Kotlin 那半退役后由本包唯一持有，不再有
`lib/` 或宿主副本）。浏览器通过包子路径消费，`scada-kernel` / `scada-host` / `scada-symbols`
等业务包按 `workspace:*` 声明该依赖；包边界检查不再豁免跨目录相对转发。

## 验收命令

只读检查，不装依赖：

```bash
cd /Users/zjarlin/projects/water-treatment
node docs/tools/check-feature-docs.mjs
node studio/scripts/feature-package-check/cli.mjs
node --test studio/scripts/feature-package-check/tests/boundaries.test.mjs
node --test studio/scripts/feature-package-check/tests/host-scripts.test.mjs
node -e "import('./studio/scripts/feature-package-check/boundaries.mjs').then(m=>{const r=m.checkPackageBoundaries(process.cwd());console.log(JSON.stringify({packages:r.packages,edges:r.edges,problems:r.problems}))})"
node /tmp/scada-split/graph-after.mjs   # 迁移期临时脚本，只用于人读的包级边清单
git -C studio diff --check
```

182 TeamCity（2026-11-17 已执行，工作目录 `/root/ci/wt-scada-split-20261117/build`，日志在 `../logs/`）：

```bash
cd studio && corepack pnpm install --no-frozen-lockfile   # EXIT=0，2.2s，48 个 workspace 项目（70-pnpm-install.log）
cd ../ui && npm ci                                        # EXIT=0，649 包 / 26s，锁文件与 HEAD 逐字节一致（71-npm-ci.log）
npm run typecheck                                         # EXIT=0（vue-tsc ×2）                          72-typecheck.log
npm test                                                  # 591/591 pass，0 fail，0 skip                72-test.log
npm run test:scada:model                                  # 441/441 pass                                72-test-scada-model.log
npm run test:catalog                                      # 40/40（3 个测试文件）                        72-test-catalog.log
npm run verify:page-catalog                               # 211 条 = 目录 8 / 页面 46 / 按钮 157         72-verify-page-catalog.log
npm run lint                                              # EXIT=0                                       72-lint.log
npm run build                                             # EXIT=0，5372 modules / 344 chunk，vite 1m14s  74-build.log
CHROME_EXECUTABLE=/root/.cache/puppeteer/chrome/linux-156.0.8078.47/chrome-linux64/chrome \
  node scripts/verify-scada-feature-packages.mjs           # 15/15 PASS，EXIT=0                          75-verify-scada.log
CHROME_EXECUTABLE=…  node scripts/verify-scada-feature-packages.mjs --self-test
                                                           # SELF-TEST PASS，EXIT=1（设计如此）          76-verify-selftest.log
npm run format:check                                      # EXIT=0（重排 3 个文件后）                    87-format-check.log
```

这条链是**串行**重跑，日志号 70–77 与上表一一对应、真实存在。

图元库扩到 **209 个**（当时定义还在迁移前的 `canvas-kernel/src/catalog/catalog.mjs`，即现在的 `canvas-kernel/frontend/catalog/catalog.mjs`，含新增 48 个；2026-11-17 已整体迁到 DB 种子）后，又用 `run-round2.sh`
在同一台 182 上串行重跑了一轮（日志 `80–86`，`80-chain.out` 为逐步 EXIT 汇总）：

| 步骤 | 结果 | 日志 |
|---|---|---|
| `npm test` | **591/591**，0 fail / 0 skip（与上一轮逐条一致） | `80-npm-test.log` |
| `test:scada:model` | **441/441** | `81-test-scada-model.log` |
| `test:code-in-database:model` | **49/49**（含 catalog） | `82-test-catalog-model.log` |
| `typecheck` | EXIT=0（`vue-tsc` ×2） | `83-typecheck.log` |
| `build` | EXIT=0，**5372 modules / 344 chunk**，vite `1m 15s`，`dist/menu-catalog.json` 99.86 kB | `84-build.log` |
| 浏览器 `test:scada-packages:browser` | **15/15 PASS**，`VERIFY_EXIT=0` | `85-verify-scada.log` |
| `--self-test` | SELF-TEST PASS，EXIT=1（设计如此） | `86-verify-selftest.log` |

catalog 与 three-bridge 的定向用例另跑一次：**31/31**（`79-catalog-bridge-tests.log`）。
第二轮数字与第一轮相同，说明扩图元只增不改既有语义；`--self-test` 在 209 版产物上依旧真实变红。
`ui/package-lock.json` 与 HEAD 逐字节相同（`75175362d6d53ee3956641d0eb19bfdc`），所以 `npm ci` 能直接过；
`test:catalog` 之前先跑过 `prepare:page-catalog`（`pnpm --frozen-lockfile` 13 个项目 + `permission-meta` 构建），
这条前置链在 `74-build.log` 里也有记录。

首次 `build` 的失败就是上文那条 `<style src>` 缺陷（`vite:vue` 报 ENOENT，`logs/40-build.log` 留证）；
另有一次 `41-build.log` 的 `ERR_PNPM_OUTDATED_LOCKFILE`（`scada-kernel` 新增 `@zjarlin/canvas-kernel@workspace:*`
后没刷锁），刷完 `pnpm-lock.yaml` 后 `43/44/74-build.log` 均 `EXIT=0`。
浏览器验收先经 `/root/wt-scada`（隔离目录、从真实锁文件 `npm ci` 重建后）跑通 15/15（`50–56` 号日志），
再回到本目录复跑复核（`75-verify-scada.log`），两次结果一致。
`format:check` 首轮（`77-format-check.log`）EXIT=1，红的正是 `ui/vite.config.ts`、
`ui/scripts/verify-source-echarts.mjs`、`ui/scripts/verify-iot-feature-packages.mjs` 这 3 个文件。
**早先记的「既有红、不改」是错的**：用 `git show origin/main:ui/<f> | prettier --stdin-filepath` 逐份比对，
这 3 个文件在 `origin/main` 上本来就合规，是本分支改脏的。CI 脚本是 `set -eu`，
`npm run format:check` 只要红的就中断后面所有步骤 —— 属本分支引入的阻断性缺陷，必须修。
按 prettier 重排后（改动纯换行/缩进：去掉空白后与改动前逐字节相同，`SAME-TOKENS` 三份全中），
`87-format-check.log` **EXIT=0**，`All matched files use Prettier code style!`。

## CI 接线（2026-11-17）

`.teamcity/Frontend.kts` 的 dev 与 prod 两条流水线都在 `verify:page-catalog -- --built` 之后各接一条
`npm run test:scada-packages:browser`。位置不能提前：它读的是 `dist` 真实产物（`dist/menu-catalog.json`
与 344 个 chunk），`build` 之前跑必然红。CI 脚本是 `set -eu`，少这一步的后果不是「少一条测试」，
而是「模型测试全绿、产物却是旧包」——`npm test` 覆盖 441 条组态模型测试，但它们是纯函数，
「文件没搬走 / 别名指错目录 / 页面 component 落到没人提供的包」这几类故障一条都看不见。

第十一条门禁把这条缺陷的另一半也固化成静态检查：CI 里那些裸 `node` 起的宿主验收脚本，只要闭包里
碰到 studio 源码别名就必须带 `--import ./scripts/scada/register-dependencies.mjs`（详见下一节）。
它比「等 CI 跑到一半炸」早一步，且不依赖是否装了依赖。

复跑口径（182，串行，工作目录 `/root/ci/wt-scada-split-20261117/build/ui`）：

| 命令 | 结果 |
|---|---|
| `npm run verify:home-overview-symbol` | 10 条全 PASS |
| `npm run build` | EXIT=0，5372 modules / 344 chunk |
| `npm run verify:page-catalog -- --built` | EXIT=0，211 条 |
| `npm run test:scada-packages:browser` | 15/15 PASS |
| `npm run verify:home-overview-menu` | 16 条全 PASS |

日志 `logs/99-ci-replay.log`（209 图元）与 `logs/100-ci-replay-242.log`（242 图元，与当前指针
`aa630cd7` 一致）各跑一遍，两遍末行都是 `ALL GREEN`。

### 补齐 CI 全链时抓到的两处格式/证据缺陷（已修）

CI 的最小复现集只覆盖 `verify:*` 与 `build`，把整条 `Frontend.kts` 步骤按顺序在 242 图元的树上重放后，
`npm run format:check` 变红，原因不是源码风格，而是**验收脚本把运行期产物写进了 prettier 的作用域**：

- `verify-profile-canvas.mjs` 的证据默认目录原为 `scripts/evidence/`，里面会生成 `proof-report.json`。
  TeamCity 复用检出目录，于是「第一次构建跑过验收 → 第二次构建的 `format:check` 扫到这份 JSON → 整条
  流水线中断」。现在默认写 `ui/artifacts/profile-canvas`（`artifacts` 在 `.prettierignore` 里，
  与其余 20 多个验收脚本一致），`PROFILE_CANVAS_EVIDENCE` 仍可覆盖。
  判据：`logs/102-profile-canvas.log` 失败证据 + `logs/104-format-check.log` 修后 `EXIT=0`。
- `scripts/profile-canvas/index.html` 缺内联 favicon。Chrome 会隐式请求 `/favicon.ico`，这条 404
  **只进 console、不进 Playwright 事件**，而脚本断言「零 console error」。182 上 151 版不打这条、
  156 版会打，于是同一条断言在两版 Chrome 上结论不同（`logs/98` 绿 / `logs/102` 红）。
  修法是补 `<link rel="icon" href="data:," />`，不放宽断言；`logs/103-profile-canvas.log` 12/12 PASS。

整链复跑（同一检出目录、串行）：
`logs/104-format-check.log`（EXIT=0）、`105-ci-rest.log`（`npm test` 591/591、`test:catalog` 40/40、
`test:code-in-database:model` 49/49 与 `:types`、`test:canvas-form-state:model` 23/23，末行 `ALL GREEN`）。

## 已知边界与残留

- `scada-widgets` 的生产源码不依赖任何组态功能包，只用平台包 `@zjarlin/canvas-kernel` 与
  `@zjarlin/ui-kit`（后者仅 `FilterBar.vue` 一处 `@ui-kit/components/tree-cascader`）；组态皮肤令牌
  `frontend/graphics/scada-theme.css` 由本包**自己持有**（它是这份令牌的最低使用方，editor 反过来按别名引用它）；
  它的 12 个测试文件为省别名表用
  `../../../../scada-kernel/frontend/graphics/scene.mjs` 这条相对路径引 `scada-kernel`，因此包级图里存在
  `scada-widgets → scada-kernel` 的测试边。门禁对测试文件放宽「跨包相对」与「深层 src」两条，
  但仍要求目标落在对方源码目录（`frontend/`）内。
- **宿主验收脚本不能用裸 `node` 起（拆包的连带约束）**：`ui/scripts/verify-*.mjs` 里有 10 条会 import
  studio 源码，而拆包后 studio 内部互引写的是 `@canvas-kernel/*` / `@scada-*` 浅别名，只有加载器能解析。
  裸 `node` 一进 studio 模块就 `ERR_MODULE_NOT_FOUND`，CI 的 `set -eu` 会中断整条 dev/prod 流水线 ——
  属拆包引入的阻断性缺陷，不是「测试环境没配好」。修法：这 10 条 script 一律
  `node --import ./scripts/scada/register-dependencies.mjs scripts/xxx.mjs`；自己手写 Vite config 的
  两条（`verify-source-echarts` / `verify-symbol-npm`）还要把 `...studioAliases()` 合进 `resolve.alias`，
  否则 Vite 侧同样解析不到。新增宿主验收脚本时照此办理，别再发明第二套别名表。
- `ui/scripts/verify-source-route.mjs` 需要 `ROUTE_SOURCE_PACKAGE` / `ROUTE_API_ASSETS` 两个环境变量，
  CI 不跑它，所以它的裸 `node` 调用也保留了（只加了 `--import`，不改断言）。
- `node /tmp/scada-split/graph-after.mjs` 会把这些测试边一并打印（含 `source-package.test.mjs` 里
  `./part${index + 1}.ts` 这类**被测试动态生成**的文件名），它们不是悬空引用，读输出时要按测试文件过滤。
- 构建层已有证据：182 上 `npm run build` 连跑两次均 `BUILD_EXIT=0`（第二次 `ELAPSED=164s`，
  `✓ 5372 modules transformed` / 344 chunk / `dist/menu-catalog.json` 99862 B），首次失败就是下面那条 `<style src>` 缺陷。但「12 个包是否各自成 chunk」
  仍看 Vite 实际切分结果，不承诺「一个包一个 chunk」；页面按 `component` 命中的运行态断言在
  `ui/scripts/verify-scada-feature-packages.mjs`，2026-11-17 在 182 上跑出 15/15 PASS（`logs/75-verify-scada.log`，隔离目录复跑见 `logs/55-verify-scada.log`），
  含 6 条菜单页面归属、9 个含 `.vue` 包的源码标记、别名与 `file:` 依赖一致性、以及 3 条负样本。
- `/tmp/scada-split/*` 是本次迁移的临时脚本，不入库；长期可复现的等价检查是
  `node studio/scripts/feature-package-check/cli.mjs`（第十条给出包数、边数与问题列表）。
- 新增能力包时不要复制 `scada-ui` 的装配逻辑：页面归属靠页面文件的目录位置与 `pages.ts` 的 glob，模块入口靠 `scada-ui/frontend/module.ts`。
- **本轮 182 构建抓到的真实缺陷（已修）**：`scada-widgets` 的 4 个页面控件
  `frontend/plugins/page-widgets/{PageCrudLayout,FilterBar,PageSplitLayout,PagePanel}.vue` 末尾写的是
  `<style src="../../graphics/scada-theme.css" />`，拆包后解析到 `scada-widgets/frontend/graphics/scada-theme.css`；
  而拆包时这份主题令牌跟着 `scada-ui/frontend/graphics/` 的其余文件去了 `scada-editor/frontend/graphics/`，
  widgets 侧解析落空，`vite:vue` 插件直接 `ENOENT: no such file or directory, open '../../graphics/scada-theme.css'`，
  `npm run build` EXIT=1。当时包级边界门禁只解析 JS import、不解析 `<style src>`，所以 `cli.mjs` 一直是绿的 ——
  **静态门禁通过不代表模板引用成立**。这条漏网已补进门禁第五条规则（`collectSpecs` 同时收
  `<style|script|template src>` 与 `.css` 的 `@import`），悬空的模板/样式引用现在会当场报红，
  并补了 7 条夹具（`boundaries.test.mjs` 29/29）。
- 修法按依赖方向定：`scada-widgets` 是最低使用方（不依赖任何组态功能包），`scada-editor` 本来就 `import`
  widgets 的实现，所以主题令牌的文件落点必须是 **`scada-widgets/frontend/graphics/scada-theme.css`**（sha 未变，
  `3ec28daadb1f9b4fb92787afd795a352d4d03d08`，8236 B，仅 `:root` / `.light` 两组 `--scada-*` 令牌，无 `url()`
  相对资源）。4 个页面控件的相对路径因此一行未改；反向（把文件留在 editor）会让 widgets → editor 成环。
  `scada-editor` 侧的唯一引用改成 Vite 别名 `@scada-widgets/graphics/scada-theme.css`，
  `scada-kernel` 下不再留副本，包归属规则 `scada-packages.mjs` 里也把 `graphics/scada-theme.css` 从
  editor 段搬到 widgets 段。
- `ui/scripts/**/Probe.vue`（14 个浏览器验收宿主页面）原先按绝对相对路径引 `scada-editor/frontend/graphics/scada-theme.css`，
  已一并改指 `scada-widgets/frontend/graphics/scada-theme.css`。这类宿主脚本不进 Vite 生产构建，
  但 `verify:*:browser` 会在 182 上真实加载它们。

## 归档（2026-11-26）

- **基线提交**：`aa630cd7`（2026-11-17，README 记录的最近一次验收提交）；宿主侧装配为 `73779e8`。
  包目录后来由 `biz/scada-*` 搬进 `packages/biz/scada/`，搬迁提交是 `3c98d87f`（2026-11-25）。
- **归档判据**：本主题约定的「`scada-ui` 拆成 12 个功能包、页面 `component` 与 URL 逐字未变」已完成，
  2026-11-17 在 182 留下可复现证据：`npm test` 591/591、`test:scada:model` 441/441、`test:catalog` 40/40、
  `verify:page-catalog` 211 条、`typecheck`、`lint`、`build` 全绿；浏览器
  `verify-scada-feature-packages.mjs` 15/15 PASS（`VERIFY_EXIT=0`），`--self-test` 确认真实变红。
  构建侧抓到并修好 1 处 `<style src>` 缺陷，该漏网已补进门禁第五条规则。
- **计数口径说明**：本主题验收的是「原 `scada-ui` 拆成 12 个包」。当前 `packages/biz/scada/` 下有 14 个目录，
  多出的两个不属于本次拆包范围：`scada-asset`（组态资产后端，走 ts-grm 查询端口）与
  `scada-resource`（第三方 SVG/GLB 素材包，只放素材不含代码），两者都不被 `scada-ui` 依赖。
- **残留（不在本主题约定范围内）**：
  1. 未部署到公网 —— 归档只覆盖 182 检出的验收，不得对外宣称已发布可用；
  2. 「12 个包是否各自成 chunk」不承诺，只看 Vite 实际切分结果；
  3. `/tmp/scada-split/*` 迁移临时脚本不入库，长期等价检查是 `node studio/scripts/feature-package-check/cli.mjs`；
  4. 拆包的连带约束仍在：`ui/scripts/verify-*.mjs` 里有 10 条必须用
     `node --import ./scripts/scada/register-dependencies.mjs` 起，裸 `node` 会中断 CI。
- **回看入口**：门禁 `node studio/scripts/feature-package-check/cli.mjs`（第十条给出包数、边数与问题列表）与
  浏览器脚本 `ui/scripts/verify-scada-feature-packages.mjs`。
