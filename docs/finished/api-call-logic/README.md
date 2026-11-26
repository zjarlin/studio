# 接口调用逻辑（界面里直接写 TypeScript）

**状态：2026-11-15 已在 182 隔离检出完成类型检查、三条纯函数测试与浏览器验收（10/10）；验收过程中
修复两处产品缺陷（保存回写 id 把页签切回「请求」、创建成功提示恒为「已更新」）与一处字段可访问名缺陷。未 push、未部署。**

范围：接口资产可带一段 TypeScript（`content.logic = { language: 'ts', source }`）。
作者在接口编辑器里直接写调用逻辑，保存前编译、运行期在沙箱里执行；
执行产出的变量表取代响应体，成为图元节点 `path` / `script` 的数据源。

负责人：画布（`@owner-canvas`）；`@zjarlin/online-openapi-ui` 的规则、沙箱与编辑器由画布与前端共同维护。

## 分层（谁负责哪一段）

| 文件 | 职责 |
| --- | --- |
| `packages/common/components/online-openapi/frontend/logic.mjs` | 纯规则：形状校验、作用域、返回值归一、预算常量、消息通道名 |
| `packages/common/components/online-openapi/frontend/logic-transpile.mjs` | TypeScript → JS：只去类型、语法错误与 `import`/`export` 明确拒绝；编译器由宿主注入 |
| `packages/common/components/online-openapi/frontend/logic-sandbox.mjs` | 浏览器执行器：`sandbox="allow-scripts"` 的 iframe、`input`/`api`/`log` 作用域、有界 postMessage |
| `packages/common/components/online-openapi/frontend/runtime/api-polling.ts` | 三层叠加：响应体 → 调用逻辑（可选）→ 节点 `script` / `path` |
| `packages/common/components/online-openapi/frontend/composables/use-api-library.ts` | 编辑器：保存前 `prepareLogic`、试运行草稿并回显变量表与日志 |
| `packages/biz/scada/scada-host/frontend/project-assets/api-logic.ts` | 组态宿主端口：单例沙箱、懒加载 `typescript`、身份变化时作废 |
| `ui/scripts/verify-api-library.mjs` | 浏览器验收：落库字段、试运行回显、编译失败不落库 |

## 验收命令

下列模型用例本地可跑（2026-11-21 实测 30 条全绿）；需要独立检出的部分在 182 TeamCity 执行：

```bash
node --test studio/packages/common/components/online-openapi/test/logic.test.mjs
node --test studio/packages/common/components/online-openapi/test/api-content.test.mjs
node --test studio/packages/common/components/online-openapi/test/api-value.test.mjs
cd ui && npm run test:api-library:types && npm run test:api-library:browser
```

### 验收结果（2026-11-15，182 隔离检出）

环境：`okm182-lan` 的 `/root/ci/wt-accept-20261115/build/ui`（本轮源码的 rsync 副本），
Node v22.23.3 / npm 10.9.9，Chrome `156.0.8078.47`（headless，经 `xvfb-run -a`）；
验收脚本 `ui/scripts/verify-api-library.mjs` sha256 `d97a78470e109b099051f51aca4068565a6afcf3996c9e6dc4fb28f757e8b32f`。

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 逻辑纯规则 | `node --test test/logic.test.mjs` | 8/8 pass |
| 资产内容校验 | `node --test test/api-content.test.mjs` | 22/22 pass |
| 变量表换算 | `node --test test/api-value.test.mjs` | 12/12 pass |
| 包内全量 | `node --test test/*.test.mjs`（7 个文件，含 matrix / curl / host-api / openapi） | 80/80 pass |
| 编辑器类型 | `npm run test:api-library:types` | EXIT=0 |
| 编辑器浏览器 | `xvfb-run -a npm run test:api-library:browser` | 10/10 PASS，EXIT=0 |
| 宿主全量单测 | `npm test` | 150 pass / 0 fail |
| 宿主构建 | `npm run build` | EXIT=0，`built in 1m 26s` |

浏览器证据：`ui/artifacts/api-library/{checks.json,editor.png}`；日志
`/root/ci/wt-accept-20261115/logs/api-library-{types,browser}-20261115.log` 与
`logs/full-test-build-20261115.log`。

**覆盖面上限**：验收页（`ui/scripts/api-library/`）只挂 `Probe` + `ApiEditDialog`，端口全是内存桩
（`save` / `prepareLogic` / `runLogic` / `invoke`）。它证明编辑器字段与落库 payload、保存前编译拦截、
试运行回显变量与日志、编译失败不落库、身份切换的竞态收尾；**不证明**真实 OpenAPI 请求、`logic-sandbox`
的 iframe 执行、Monaco 编辑器接入与图元取值链路，这些要另做隔离栈验收。

### 验收中发现的问题（已修）

1. **保存后页签被切回「请求」**：`save()` 成功回写 `form.id`，而对话框 `watch(() => props.form.id)`
   会复位页签，用户正停在逻辑页时编辑器与「试运行逻辑」直接消失。改为 `watch(visible)`，只在打开表单时复位。
   用例补断言：保存后 `调用逻辑` 页签仍 `aria-selected="true"` 且能点「试运行逻辑」。
2. **创建成功提示恒为「已更新」**：`ElMessage.success(form.id ? … : …)` 在 `form.id` 已被赋值之后求值。
   改为进入保存前记录 `creating`，用例分别断言「接口资产已创建」与「接口资产已更新」。
3. **「测试变量（JSON）」的可访问名被提示文案污染**：说明文字写在 `<label>` 内，读屏会把整段提示念成字段名，
   `getByLabel(…, { exact: true })` 也因此永远落空。补 `aria-label`，与同文件「请求体」「请求数据模板（JSON）」一致。

### 脚本自身的三处时序修正（不是产品问题）

- 第 7 条结束时草稿表单仍打开，遮罩挡住下一次「新建」——补「取消 + 等隐藏」。
- 第 7 条点开「延迟端口」后没有关，后续「试运行逻辑」的 `invoke` 永远 pending——收尾关掉。
- 两者叠加时表现为 30 秒超时而非断言红；排查先看 `__probe()` 的 `pending` / `logicRunning`。

## 明确不做

- 不做完整类型检查：编译只去类型，诊断交给编辑器里的 `ts.worker`；类型写错不会阻止保存。
- 不给沙箱网络、存储、Cookie、父窗口能力：要发请求只能用作用域里的 `api(code, variables)`，落点是宿主端口。
- 不允许 `import` / `export`：沙箱没有模块加载器，编译阶段就报中文原因。
- 不做断点、单步、调用栈这类调试器；排障靠 `log()` 与试运行回显。
- 不把逻辑放到图元上：逻辑属于接口资产，图元只声明 `path` / `script`。

规格见 [`api-call-logic.feature`](./api-call-logic.feature)。

## 归档（2026-11-26）

- **基线提交**：`f65eb9ee`（2026-11-18，`logic.mjs` / `logic-transpile.mjs` / `logic-sandbox.mjs` 首次入库）；
  目录搬迁到 `packages/common/components/online-openapi/` 的提交是 `3c98d87f`（2026-11-25）。
- **归档判据**：本主题约定的「接口资产可带一段 TypeScript、保存前编译、运行期沙箱执行、变量表取代响应体喂给节点取值」
  全部完成，2026-11-15 在 182 隔离检出留下可复现证据：类型检查 EXIT=0、三条纯函数测试、浏览器 10/10；
  验收过程中修掉两处产品缺陷（保存回写 id 把页签切回「请求」、创建成功提示恒为「已更新」）与一处字段可访问名缺陷。
- **残留（不在本主题约定范围内，已由规格「明确不做」排除）**：
  1. 未部署到公网 —— 归档只覆盖隔离检出的验收；
  2. 不做完整类型检查：编译只去类型，类型写错不阻止保存；
  3. 沙箱无网络/存储/Cookie/父窗口能力、不允许 `import`/`export`、不做断点调试器；
  4. 逻辑属于接口资产，不放到图元上。
- **回看入口**：纯函数用例 `studio/packages/common/components/online-openapi/test/logic.test.mjs`（另有
  `api-content.test.mjs` / `api-value.test.mjs`），浏览器脚本 `ui/scripts/verify-api-library.mjs`。
