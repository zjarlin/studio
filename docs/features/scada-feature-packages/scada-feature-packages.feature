@scada-feature-packages @owner-canvas @implemented-unverified
Feature: SCADA 组态按功能拆包
  12 个功能包已经拆开并提交推送（分支 `codex/scada-feature-packages`，最近验收提交 Studio `aa630cd7`、宿主 `73779e8`），静态门禁在本机全绿；
  2026-11-17 在 182 串行重跑 `npm test` 591/591、`test:scada:model` 441/441、`test:catalog` 40/40、
  `verify:page-catalog` 211 条、`typecheck`、`lint` 与 `build`，
  浏览器验收 `verify-scada-feature-packages.mjs` 15/15 PASS（`--self-test` 亦确认断言会真实变红）。
  图元库扩到 209 个后又在 182 串行重跑一轮（日志 `logs/80–86`）：`npm test` 591/591、
  `test:scada:model` 441/441、`test:code-in-database:model` 49/49、`typecheck`、`build`
  （5372 modules / 344 chunk）与浏览器 15/15 全部同数复现，catalog+three-bridge 定向 31/31。
  图元库再从 242 扩到 254（第十六轮 +12，无删除无改名）：254 图元树已在 182 跑完整链（日志 `logs/108–115`）——
  catalog 13/13、three-bridge 19/19、`test:catalog` 40/40、`npm test` 592/592（242 树上是 591，+1 即本轮新增用例）、
  `build` EXIT=0（5372 modules）、`verify:page-catalog -- --built` 211 条、浏览器 15/15 PASS。
  无族清单与近似集口径见 README「图元口径」。
  标签仍是 `@implemented-unverified`：构建、单测与浏览器运行态都有证据，但未部署，
  不得对外宣称已发布可用。

  Rule: 包级依赖只允许向下
    Scenario: R1.1 包级依赖图无环
      Given 12 个组态功能包与它们依赖的平台包都在图里
      When 运行 `node -e` 调 `checkPackageBoundaries` 做 Tarjan 判定
      Then `problems` 为空、`packages` 为 12、`edges` 为 55
      And `node /tmp/scada-split/graph-after.mjs` 输出「包级 SCC：无环」（迁移期人读脚本，不入库）
      And 长期可复现的等价判定是 `node studio/scripts/feature-package-check/cli.mjs` 第十条

    Scenario: R1.2 kernel 不依赖任何界面与请求实现
      Given `biz/scada-kernel` 是场景模型与纯协议包
      When 扫描它的源码字符串
      Then 不出现 `from 'vue'`、`element-plus`、`axios` 或任何 `@scada-*` 别名
      And 它的 `peerDependencies` 只有 `@zjarlin/canvas-kernel`

    Scenario: R1.3 装配壳不再实现任何一项能力
      Given `biz/scada-ui` 只剩工作台、发布对话框、模块入口与页面符号适配
      When 检查它的 `peerDependencies`
      Then 含 `@zjarlin/scada-editor`、`@zjarlin/scada-runtime`、`@zjarlin/scada-symbols`、`@zjarlin/scada-widgets`、`@zjarlin/scada-flow`
      And 所有 `@zjarlin/*` 条目都写成 `workspace:*`

  Rule: 跨包只走包导出
    Scenario: R2.1 跨包不得写相对路径
      Given 两个不同功能包之间互引
      When 门禁解析该 import 的目标
      Then 目标落在发送方包目录之外即报「跨包相对路径」
      And 生产源码里 0 条命中（测试文件按 `TEST_RE` 放宽，但目标仍须落在对端 `src/` 内）

    Scenario: R2.2 跨包不得伸手进别人 src
      Given 包清单只导出 `.`、具名入口与 `./src/*` 中的显式文件
      When 调用方写 `@scada-kernel/frontend/graphics/scene.mjs` 这类深层路径
      Then 门禁报「伸手进别人 src」
      And 正确写法是 `@zjarlin/scada-kernel` 或它的具名导出 `./scene`

  Rule: 模板与样式引用同样要能解析
    Scenario: R2.3 悬空的 `<style src>` / `@import` 必须报红
      Given `.vue` 的 `<style src>` `<script src>` `<template src>` 与 `.css` 的 `@import` 不是 JS import
      When `vite:vue` 在构建期真的去读这个路径
      Then 缺文件就是 `ENOENT`，而 `vue-tsc` 完全不报
      And 门禁第五条把它们与 JS import 走同一套解析、同一条报错文案「模板/样式引用解析不到文件」
      And 负样本：把 `FilterBar.vue` 的 `<style src>` 改成不存在的目录，`cli.mjs` EXIT=1 且点名该行
      And 夹具：`boundaries.test.mjs` 有 7 条模板/样式引用用例，合计 29/29 通过

  Rule: 包清单契约一致
    Scenario: R3.1 每个包都满足同一份清单契约
      Given 12 个 `biz/scada-*` 包
      When 逐个读 `package.json`
      Then 都满足 `private: true`、`type: module`、有 `version` 与中文 `description`
      And 都导出 `.` 与 `./src/*` 且目标文件存在
      And 都不写 `dependencies`，只用 `peerDependencies`

    Scenario: R3.2 清单指向不存在的文件即失败
      Given 有人重命名了 `exports` 指向的实现文件
      When 运行 `node studio/scripts/feature-package-check/cli.mjs`
      Then 第十条打印「包清单契约」类问题并以 EXIT=1 退出
      And 旁证：`node --test studio/scripts/feature-package-check/boundaries.test.mjs` 29/29 通过

  Rule: 页面归属与 URL 不变
    Scenario: R4.1 六个菜单页面各自落在唯一功能包
      Given 后端下发的 6 条组态菜单 `component` 未变
      When 检查 `v-meta` 与包根 `pages.config.json`
      Then `scada/home/index`、`scada/profile/index`、`scada/published/index` 在 `scada-runtime`
      And `scada/symbols/index` 在 `scada-symbols`、`scada/text-to-3d/index` 在 `scada-3d`、`scada/screen/index` 在 `scada-ui`
      And 锚点只写 `parentName` + `name`，`path` / `hidden` / `permission` / `keepAlive` 全在包根配置里

    Scenario: R4.2 宿主菜单可达性仍成立
      Given 宿主 `ui/package.json` 装了 12 个 `file:../studio/packages/biz/scada-*`
      When 门禁第七条比对后端下发的 27 个菜单页面
      Then 每个页面的提供方都在已安装依赖里
      And 第八条确认每条宿主依赖都能解析到真实目录与同名包

  Rule: 共用运行时源码保留一份
    Scenario: R5.1 export * 转发只对 studio/lib 豁免
      Given `scada-kernel/frontend/runtime/assets.mjs` 与 `script.mjs` 各只有一行 `export *`
      When 门禁判断该文件是否豁免
      Then 仅当文件内容纯为 `export *` 且每条目标都在 `studio/lib/` 下才放行
      And 目标指向 `studio/lib` 之外、或文件里混入 `import` / 业务代码时一律报错

  Rule: CI 必须跑到「页面真的来自新包」
    Scenario: R7.1 宿主验收脚本能解析 studio 源码别名
      Given 组态拆包后 studio 源码之间用 `@canvas-kernel/*` / `@scada-*` 浅别名互引
      When CI 用裸 `node scripts/verify-*.mjs` 起这些宿主验收脚本
      Then 一进 studio 模块就 `ERR_MODULE_NOT_FOUND`，`set -eu` 下中断整条 dev/prod 流水线
      And 10 条 script 改为 `node --import ./scripts/scada/register-dependencies.mjs`
      And 手写 Vite config 的 2 条另把 `...studioAliases()` 合进 `resolve.alias`

    Scenario: R7.2 build 之后必须跑组态浏览器验收
      Given `npm test` 的 441 条组态模型测试都是纯函数
      When 只跑模型测试、不跑浏览器验收
      Then 「文件没搬走」「别名指错目录」「页面 component 落到没人提供的包」三类故障全绿漏过
      And `.teamcity/Frontend.kts` 的 dev 与 prod 都在 `verify:page-catalog -- --built` 之后接 `npm run test:scada-packages:browser`
      And 复跑证据 `logs/100-ci-replay-242.log`：build EXIT=0 → 页面目录 211 条 → 浏览器 15/15 PASS → 末行 `ALL GREEN`

  Rule: 验收脚本的运行期产物不得进格式门禁
    Scenario: R8.1 证据目录不在 prettier 作用域内
      Given 验收脚本每跑一次就写截图与 `proof-report.json`
      When 证据目录留在 `ui/scripts/` 下、而 `format:check` 扫整个 `ui`
      Then TeamCity 复用检出目录时，第二次构建在格式检查这一步中断
      And 默认证据目录改到 `ui/artifacts/profile-canvas`（`artifacts` 已在 `.prettierignore`）
      And `PROFILE_CANVAS_EVIDENCE` 仍可覆盖，`logs/104-format-check.log` EXIT=0

    Scenario: R8.2 夹具页必须有内联 favicon
      Given 浏览器会隐式请求 `/favicon.ico`，这条 404 只进 console、不进 Playwright 事件
      When 验收脚本断言「零 console error」
      Then 缺内联 favicon 时断言结论随 Chrome 版本翻转（182 上 151 绿 / 156 红）
      And 修法是补 `<link rel="icon" href="data:," />`，不放宽断言
      And 旁证：`logs/102-profile-canvas.log` 红、`logs/103-profile-canvas.log` 12/12 PASS

  Rule: 宿主验收脚本必须带别名加载器
    Scenario: R9.1 裸 node 加载 studio 源码即报红
      Given 拆包后 studio 源码之间用 `@canvas-kernel/*` / `@scada-*` 浅别名互引，只有 Vite 与 `tsc` 认识
      When `ui/package.json` 仍用裸 `node scripts/verify-*.mjs` 起验收脚本
      Then 一进 studio 模块就 `ERR_MODULE_NOT_FOUND`，`set -eu` 下中断整条 dev/prod 流水线
      And 第十一条门禁（`host-scripts.mjs`）沿相对 import 走传递闭包，命中 studio 别名的脚本必须带 `--import`
      And 负样本：删掉 1 条加载器 → `cli.mjs` EXIT=1 且点名该 script、入口文件、命中文件名与别名；10 条全删 → 10 条全点名
      And 真实树：`checked=83`、`guarded=10`、`problems=0`，与手工修过的 10 条完全一致
      And 182 复跑证据：`logs/106-feature-check.log`（`CLI_EXIT=0`）与 `logs/107-host-scripts-test.log`（9/9，`TEST_EXIT=0`）

    Scenario: R9.2 命令切分与注释剥离的误报边界
      Given `--import ./scripts/scada/register-dependencies.mjs` 的值本身也是 `.mjs`，注释里也写着别名示例
      When 门禁切命令 token、剥注释后再扫 import
      Then 加载器的值不算入口，否则「已带加载器」的脚本会被反判成缺加载器
      And 注释里的 `import ... from '@page-agent'` 不算真实引用（`test:scada-packages:browser` 曾被这样误报）
      And 字符串里的 `https://` 不被当成行注释起点，否则其后的真实 import 被吞掉
      And 闭包里相对 import 解析不到真实文件时记入 `unresolved` 取证清单——既不算命中，也不静默当成「没有依赖」
      And 旁证：`node --test studio/scripts/feature-package-check/host-scripts.test.mjs` 9/9

  Rule: 图元库扩充必须两侧同源、无族要留痕
    Scenario: R10.1 新增图元同时落 fixture、3D 映射与词条
      Given 图元既是画布素材也是一份「语义声明」（设备族、端口介质与方向）
      When 向 fixture `packages/common/canvas-kernel/frontend/catalog/fixtures/industrial-symbols.json` 追加 12 个图元（242 → 254）
        # 2026-11-17 起图元定义不再写进 `catalog.mjs`：几何随 iot-scada 迁移种入 `iot_scada_asset`（`kind='SYMBOL'`），
        # 代码里只剩协议。改图元 = 改 fixture + 重跑生成器，两份 SQL 不得手改。
      Then 三条事实源必须同步：fixture 的 `equipmentType`、`bridge.mjs` 的 `SYMBOL_EQUIPMENT_TYPES`、`messages.ts` 的中英文词条
      And 两者不一致时 `bridge.test.mjs` 的「逐条一致」用例报红并点名图元 code，而不是静默走另一条分支
      And 词条缺失不得靠回退到 code 掩盖：254/254 中英文全覆盖
      And 种子迁移与 fixture 同源可复算：`node studio/scripts/scada-symbols/build-seed-migrations.mjs --check` EXIT=0

    Scenario: R10.2 借族表达必须进近似集，语义正确的族不许借
      Given 3D DSL 的设备族是固定 12 类，新增族要同时写几何构造器
      When 图元只能落在「形状最近」的族上
      Then 该图元必须同时进 `APPROXIMATED_SYMBOLS`，转换报告逐台写「暂用 X 设备族近似表达」
      And 反向也成立：族本来就对的图元（`condensate-polisher` 的罐体 + 树脂层 → `filter`）不许进近似集
      And 无族图元照旧落到 `no supported equipment`，不从图纸上静默消失，`equipmentOverrides` 逃生口仍在
      And 旁证：`node --import ./scripts/scada/register-dependencies.mjs --test …/bridge.test.mjs` 19/19（`logs/109-bridge-254.log`）
      And 负样本：删掉 `condensate-polisher` 的映射 → 3 条用例报红；只把它塞进近似集 → 报「近似告警与借族口径不一致」

  Rule: 拼装粒度可独立选择
    Scenario: R6.1 三种装法都自洽
      Given 宿主可以只装部分组态包
      When 选择「全量」「只运行态」「只编辑器」
      Then 全量是 `@zjarlin/scada-ui`，运行态是 `@zjarlin/scada-runtime`，编辑器是 `@zjarlin/scada-editor` + `@zjarlin/scada-kernel`
      And 三者都不需要改图纸数据格式或后端菜单

  静态验收命令（仓库根，本机可跑）：
  ```bash
  node docs/tools/check-feature-docs.mjs
  node studio/scripts/feature-package-check/cli.mjs
  node --test studio/scripts/feature-package-check/boundaries.test.mjs
  node --test studio/scripts/feature-package-check/host-scripts.test.mjs
  node --test studio/packages/common/canvas-kernel/frontend/catalog/catalog.test.mjs
  node --test studio/packages/biz/scada-3d/frontend/graphics/three-bridge/bridge.test.mjs
  node /tmp/scada-split/graph-after.mjs
  git -C studio diff --check
  ```

  曾经的盲区（现已补上）：`.vue` 的 `<style src="...">` 与 `<template src="...">` 不是 JS import，
  包级边界门禁最初不解析它们。182 首次构建就是这么抓到第一处真实缺陷的：`scada-widgets` 的 4 个页面控件
  指向 `../../graphics/scada-theme.css`，而该文件拆包时跟着去了 `scada-editor`，
  `vite:vue` 报 `ENOENT`、`build` EXIT=1。缺陷本身修好了（主题令牌落到最低使用方
  `scada-widgets/frontend/graphics/scada-theme.css`，editor 侧改走 Vite 别名）；盲区也补上了 ——
  门禁第十条现在解析模板/样式引用，悬空即报红，`boundaries.test.mjs` 29/29。见 README「已知边界与残留」。

  运行验收（182 TeamCity，2026-11-17 串行重跑，日志 `logs/70–77`；扩到 209 图元后第二轮 `logs/80–86` 同数复现）：
  ```bash
  cd studio && corepack pnpm install --no-frozen-lockfile   # 70-pnpm-install.log
  cd ../ui && npm ci                                        # 71-npm-ci.log
  npm run test:scada:model    # 441/441                     72-test-scada-model.log
  npm test                    # 591/591，0 fail，0 skip     72-test.log
  npm run test:catalog        # 40/40                       72-test-catalog.log
  npm run verify:page-catalog # 211 条 = 目录 8 / 页面 46 / 按钮 157   72-verify-page-catalog.log
  npm run typecheck           # EXIT=0                      72-typecheck.log
  npm run lint                # EXIT=0                      72-lint.log
  npm run build               # EXIT=0，5372 modules / 344 chunk      74-build.log
  npm run verify:page-catalog -- --built   # 211 条，dist 与工作树逐字节一致   99-ci-replay.log
  npm run test:scada-packages:browser     # 15/15 PASS，CI 新增步骤          99/100-ci-replay-*.log
  CHROME_EXECUTABLE=/root/.cache/puppeteer/chrome/linux-156.0.8078.47/chrome-linux64/chrome \
    npm run test:scada-packages:browser   # 15/15 PASS，VERIFY_EXIT=0  75-verify-scada.log
  node scripts/verify-scada-feature-packages.mjs --self-test   # SELF-TEST PASS：故意写错包名即变红  76-verify-selftest.log
  npm run format:check        # EXIT=0（3 个文件重排后）    87-format-check.log
  ```
  浏览器 15 条覆盖：6 条菜单页面的 `component` → 提供包归属、`scada-ui` 只剩装配壳、
  画面工作台 DOM 带 `scada-ui` 源码位置、9 个含 `.vue` 的包都在产物里留下源码标记、
  `scada-kernel`/`scada-host`/`scada-cad` 无 `.vue` 且 `exports["."]` 指向真实文件、
  别名表与 `ui/package.json` 的 12 条 `file:` 依赖一致，以及停用菜单、构建里缺失的 `component`、
  发布快照缺图纸 3 条负样本。日志：182 `/root/ci/wt-scada-split-20261117/logs/75-verify-scada.log`（隔离目录复跑 `55-verify-scada.log`）。
