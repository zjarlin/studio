# 在线接口工作台：curl 导入（⌘O）与画布取值绑定

**状态：2026-11-19 已在 182 隔离检出（`/root/ci/wt-curl-20261119`）跑完 curl 侧 12/12、
绑定侧 5/5 两条浏览器验收与两条负样本，两处 `vue-tsc` 与 `iot-scada` 模块 176/176 单测全绿，
提交前在同一检出复跑一轮结果不变；未 push、未部署。**

范围：`@zjarlin/online-openapi-ui` 的接口资产工作台在浏览器侧的三件事——
（1）`⌘O` / `Ctrl+O` 打开「粘贴 curl 新建接口」，把一条 curl 变成接口草稿；
（2）编辑器里的「原始 curl」与表单双向对照，凭据可打码；
（3）画布组态把接口响应里的字段绑到图元（`[0].name`、`$`），一次请求喂多个读数。

负责人：画布（`@owner-canvas`）。规则集在两处：`packages/common/components/online-openapi/frontend`
（curl 与取值路径的纯函数、面板与试读组件）、`packages/biz/scada/scada-runtime/frontend/project-assets`
（组态绑定弹窗）；服务端白名单与网关在 `lib/common/online-openapi`。

## 分层（谁负责哪一段）

| 文件 | 职责 |
| --- | --- |
| `packages/common/components/online-openapi/frontend/curl.mjs` | 纯函数：`parseCurl`（curl → 配方）、`buildCurl`（配方 → curl）、`curlDraft`（配方 → 草稿）、`isSensitiveHeader` |
| `packages/common/components/online-openapi/frontend/components/CurlImportDialog.vue` | ⌘O 的落点：一个输入框，粘完预览方法与地址，只回填编辑器不直接落库 |
| `packages/common/components/online-openapi/frontend/components/ApiLibraryPanel.vue` | 快捷键作用域：`shortcutBlocked()` / `onShortcut`（页签、禁用、保存中、已有对话框、`v-show` 隐藏） |
| `packages/common/components/online-openapi/frontend/components/ApiEditDialog.vue` | 「原始 curl」折叠面板：表单 → curl 重算、curl → 「应用到表单」、隐藏凭据 |
| `packages/common/components/online-openapi/frontend/components/ApiFieldProbe.vue` | 试读一次真实响应，摊平成可点选路径（根数组分「整包 + 行模板」两层） |
| `packages/common/components/online-openapi/frontend/api-value.mjs` | 取值路径语法与读取：`parseValuePath`、`readValuePath`、`flattenPaths`、`stripRootPrefix` |
| `packages/common/components/online-openapi/frontend/runtime/api-polling.ts` | `fetchApiValues`：同 `code` 只请求一次，再按各自 `path` / 脚本取值 |
| `packages/biz/scada/scada-runtime/frontend/project-assets/DrawingApiBinding.vue` | 组态绑定：取值方式、路径校验与拒收回填、试读选字段接线 |
| `lib/common/online-openapi/impl-online-openapi-ktor` | 服务端网关：origin 白名单、方法白名单、64 KiB 上限、超时 |
| `ui/scripts/verify-api-curl*.mjs`、`ui/scripts/verify-api-binding*.mjs` | 浏览器验收与各自的负样本 |

## 验收命令

本地可跑 `node --test` 静态用例；浏览器与需要隔离检出的部分在 182 执行：

```bash
# 纯函数（本机也能跑）
node --test studio/packages/common/components/online-openapi/test/curl.test.mjs
node --test studio/packages/common/components/online-openapi/test/api-value.test.mjs
node --test studio/packages/common/components/online-openapi/test/*.test.mjs
cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-kernel/tests/api-binding.test.mjs'

# 浏览器（必须在 182，本地没有 Chrome 依赖）
cd ui
npx vue-tsc --noEmit -p scripts/api-curl/tsconfig.json
npx vue-tsc --noEmit -p scripts/api-binding/tsconfig.json
CHROME_EXECUTABLE=/usr/bin/chromium xvfb-run -a node scripts/verify-api-curl.mjs
CHROME_EXECUTABLE=/usr/bin/chromium xvfb-run -a node scripts/verify-api-curl-negative.mjs
CHROME_EXECUTABLE=/usr/bin/chromium xvfb-run -a node scripts/verify-api-binding.mjs
CHROME_EXECUTABLE=/usr/bin/chromium xvfb-run -a node scripts/verify-api-binding-negative.mjs

# 服务端取值路径的 JVM 侧（182，Amper 检出）
cd /root/wt-kotlin-api-20261119 && ./kotlin test -m iot-scada
```

### 验收结果（2026-11-19，182 隔离检出 `/root/ci/wt-curl-20261119`）

环境：`okm182-lan`（192.168.31.182，root，BatchMode），Node v22.23.3，
Chrome `/usr/bin/chromium`（headless，经 `xvfb-run -a`），`vite 8.3.6`。
脚本指纹：`verify-api-curl.mjs` sha256 `284c6bfa522869dc276778fb56ddc186b9b8f43cdffa848cc45863b78676ece8`、
`verify-api-binding.mjs` sha256 `f6c04d0746d090bfffd31f1027000e60323a0d5e6e5340c83f5a21682c035c10`、
`verify-api-binding-negative.mjs` sha256 `dc2ba7c80fc62a824ec8fea0fd37abf043facb69b7c3c774be81c65023257ed5`。

| 项 | 命令 | 结果 |
| --- | --- | --- |
| curl 纯函数 | `node --test test/curl.test.mjs` | 22 pass / 0 fail |
| 取值路径纯函数 | `node --test test/api-value.test.mjs` | 14 pass / 0 fail |
| 包内全量 | `node --test test/*.test.mjs`（7 个文件） | 90 pass / 0 fail |
| 取值路径四处对齐 | `node scripts/scada/run-tests.mjs '../studio/.../api-binding.test.mjs'` | 6 pass / 0 fail |
| curl 面板类型 | `npx vue-tsc --noEmit -p scripts/api-curl/tsconfig.json` | EXIT=0 |
| curl 面板浏览器 | `xvfb-run -a node scripts/verify-api-curl.mjs` | 12/12 PASS，EXIT=0 |
| curl 侧负样本 | `xvfb-run -a node scripts/verify-api-curl-negative.mjs` | PASS，`checks[1].passed=false`，`errors: []` |
| 绑定面板类型 | `npx vue-tsc --noEmit -p scripts/api-binding/tsconfig.json` | EXIT=0 |
| 绑定浏览器 | `xvfb-run -a node scripts/verify-api-binding.mjs` | 5/5 PASS，EXIT=0 |
| 绑定侧负样本 | `xvfb-run -a node scripts/verify-api-binding-negative.mjs` | PASS，恰好第 2 条红，`errors: []` |
| JVM 路径校验与取值 | `./kotlin test -m iot-scada`（182，UTF-8 环境） | 176/176 successful，0 failed，31 containers successful |

浏览器证据（182 上）：`ui/artifacts/api-curl/{checks.json,editor.png,probe-fields.png}`、
`ui/artifacts/api-binding/{checks.json,binding-dialog.png,runtime.png}`、
`ui/artifacts/api-curl-negative/checks.json`、`ui/artifacts/api-binding-negative/checks.json`；
Kotlin 日志 `/tmp/iot-scada-test2.log`（`[176 tests successful] [0 tests failed]`）。

## 覆盖面上限

- 验收页（`ui/scripts/api-curl/`、`ui/scripts/api-binding/`）只挂被测组件：前者的端口是内存桩，
  后者拦截全部 `/admin-api` 请求（`GET /iot/scada-asset/apis/users`、`POST /iot/scada-asset/actions`、
  `GET /iot/device/page`）。它证明快捷键作用域、表单与 curl 的双向一致性、落库 payload、
  路径点选与拒收、运行态读数与请求去重；**不证明**真实 OpenAPI 请求、服务端白名单在真实部署下的行为、
  多租户头与鉴权链路。
- 后端白名单（R5）只做了源码口径核对，没有跑真实网关的正负样本，因此这里不写「网关已验」。
- `iot-scada` 的 176/176 是模块级单测，不等于端到端部署验收。

### 复跑（2026-11-19 晚，同一检出，提交前复核）

上面那批证据来自工作树快照；提交前在同一个 `/root/ci/wt-curl-20261119` 重跑了一遍，
并被 9 个关键文件的 sha256 与本地工作树逐项比对确认一致（`curl.mjs`、`api-value.mjs`、
`CurlImportDialog.vue`、`ApiFieldProbe.vue`、`DrawingApiBinding.vue`、四个 `verify-api-*` 脚本）。

| 项 | 结果 |
| --- | --- |
| `verify-api-curl.mjs` | 12/12 PASS，EXIT=0 |
| `verify-api-curl-negative.mjs` | PASS，EXIT=0 |
| `verify-api-binding.mjs` | 5/5 PASS，EXIT=0 |
| `verify-api-binding-negative.mjs` | PASS，EXIT=0 |
| `vue-tsc -p scripts/api-curl/tsconfig.json` | EXIT=0 |
| `vue-tsc -p scripts/api-binding/tsconfig.json` | EXIT=0 |
| `./kotlin test -m iot-scada`（`/root/wt-kotlin-api-20261119`） | 31 containers successful / 176 tests successful / 0 failed |

复跑日志（182）：`/root/ci/wt-curl-20261119/logs/verify-api-{curl-rerun2,binding,curl-negative,binding-negative}-rerun.log`
与 `tsc-api-{curl,binding}-rerun.log`（两条 tsc 日志为空即无诊断），Kotlin 为 `/tmp/iot-scada-test3.log`。

一条环境注记：`verify-api-curl.mjs` 第一次复跑时 `page.goto` 在 30s 超时——
那台机器当时 load average 13.5，`/tmp/api-curl-vite` 依赖预打包冷启动吃满了时间，
`127.0.0.1:5259` 还没起来。缓存预热后原样重跑即 12/12。这不是断言失败，
但说明这套脚本在机器繁忙时会假红，必须以「服务是否真的监听」区分。

## 实测中修掉的三处脚本缺陷（不是产品缺陷）

1. `selectOption` 即使值没变也派发 `change`，而 `DrawingBindingDialog.switchMode()` 收到 `change` 会清空草稿，
   第 4 条断言看到的已不是「已保存的绑定」。改为值不同才 `selectOption`。
2. 定时轮询与「保存后立即取值」重叠，同一轮请求被记两次，`invokes` 变 2（假红）。
   `Probe.vue` 里把 `refresh()` 串行化（`queue = queue.then(run, run)`）。
3. `shapes` 写成常量数组会把首次渲染的绑定冻结，保存后只有画布看得到；改为 `computed`，
   并在 `scene.d.mts` 中 `shapes?` 可选的前提下用 `shapes.value`。

## 文档门禁

父仓库的 `node docs/tools/check-feature-docs.mjs` **只扫描父仓库自己的 `docs/features`（7 个主题）**，
studio 的 `docs/features` 是另一棵树、不在它的扫描范围里，所以它通过不代表本主题结构合格。
本轮用同一份脚本、只把根目录换成 `studio/` 复跑（`GATE_ROOT` 补丁版，放在 `/tmp/gate2/`，不入库）：
studio 侧存量共 64 条问题（`everything-is-symbol` 缺证据块、`html-in-canvas-*` 缺「不做」段落、
`published-drawing-pages` 的 `.feature` 没有标签行、`docs/finished` 索引漏登记等），
**本主题 0 条**。存量问题不在本次范围内，未改动。

## 与本次交付同批出现的他人改动

- Studio 提交 `b2e21865`（提交信息 `change`）里包含本主题的产品改动
  `project-assets/DrawingApiBinding.vue`（`pathRejected` / `pathInput` / 非法路径回填）与
  `scada-host/frontend/i18n/messages.ts`（`scada.bindingApiPathRejected`），
  同一提交还带 60 余个与本功能无关的注释中文化。
- `lib/biz/iot/iot-scada/src/test/.../IndustrialSymbolSeedMigrationTest.kt` 有一行修正
  （`revisions[code]?.toLong() ?: 1L`）：`expectedRevision` 与 `rows.getLong` 都用 `Long`，
  用 `Int` 字面量让 `assertEquals` 推不出类型参数、整个 `iot-scada` 测试模块编译失败。
  这一行不是本功能引入，是为了让上面的 176/176 能跑起来；已单独提交为
  `44f27787 fix(iot-scada): 修正图元种子迁移测试的修订号类型，恢复模块编译`。

## 明确不做

- 不做完整的 Postman：没有环境变量库、Collection 目录、Cookie 罐、证书管理与请求历史。
- 不在浏览器直连目标地址：请求一律由宿主端口发出，`http(s)` 之外与未列入白名单的 origin 直接拒绝。
- 不把 curl 当脚本执行：只识别方法、地址、请求头、请求体四类参数，`|`、`>`、`$(...)` 这类 shell 构造不解释。
- 不让打码后的 curl 回写表单：`***` 一旦落库凭据就真的没了，勾选「隐藏凭据」时输入框只读、应用按钮禁用。
- 不做取值表达式：路径只有点号与下标（`a.b[0].c`），遍历、求和、拼串要写取值脚本。
- 不在试读面板里假装能表达聚合：根是数组时只列「整包 `$`」与「第一行模板 `[0].x`」，逐行算术交给脚本。

规格见 [`online-api-curl-workbench.feature`](./online-api-curl-workbench.feature)。
与之相邻的「接口里写 TypeScript」主题是 [接口调用逻辑](../api-call-logic/README.md)，两者共用同一份接口资产但不重叠。

## 归档（2026-11-26）

- **基线提交**：`f65eb9ee`（2026-11-18，`curl.mjs` / `api-value.mjs` / `ApiFieldProbe.vue` 首次入库）；
  目录搬迁到 `packages/common/components/online-openapi/` 的提交是 `3c98d87f`（2026-11-25）。
- **归档判据**：本主题约定的三件事（⌘O 粘贴 curl 建接口、curl 与表单双向对照且凭据可打码、
  画布图元按响应字段绑定取值含根数组 `[0].name`）全部完成，2026-11-19 在 182 隔离检出
  `/root/ci/wt-curl-20261119` 留下可复现证据：curl 侧浏览器 12/12 + 负样本 PASS、绑定侧 5/5 + 负样本恰好一条红、
  两处 `vue-tsc` EXIT=0、`iot-scada` 模块 176/176、包内纯函数 90/90、取值路径对齐 6/6；
  提交前在同一检出复跑一轮，结果不变。
- **残留（不在本主题约定范围内，已由规格「明确不做」排除）**：
  1. 未部署到公网 —— 归档只覆盖隔离检出的验收；
  2. 服务端 origin/方法白名单只做源码口径核对，未做线上运行验证；
  3. 不做完整 Postman（无环境变量库/Collection/Cookie 罐/证书管理/请求历史）、不在浏览器直连目标地址、
     不把 curl 当脚本执行、不让打码后的 curl 回写表单、不做取值表达式与聚合表达。
- **回看入口**：纯函数用例 `studio/packages/common/components/online-openapi/test/curl.test.mjs` 与
  `api-value.test.mjs`，浏览器脚本 `ui/scripts/verify-api-curl*.mjs`、`ui/scripts/verify-api-binding*.mjs`。
