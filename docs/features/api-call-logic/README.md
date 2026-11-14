# 接口调用逻辑（界面里直接写 TypeScript）

**状态：2026-11-14 实现已写入（编辑器「调用逻辑」页签、保存前编译、沙箱执行器、轮询接线），
纯函数测试在本机通过；浏览器用例与 182 TeamCity 构建尚未执行，不标记通过。**

范围：接口资产可带一段 TypeScript（`content.logic = { language: 'ts', source }`）。
作者在接口编辑器里直接写调用逻辑，保存前编译、运行期在沙箱里执行；
执行产出的变量表取代响应体，成为图元节点 `path` / `script` 的数据源。

负责人：画布（`@owner-canvas`）；`@zjarlin/online-openapi-ui` 的规则、沙箱与编辑器由画布与前端共同维护。

## 分层（谁负责哪一段）

| 文件 | 职责 |
| --- | --- |
| `packages/common/online-openapi/src/logic.mjs` | 纯规则：形状校验、作用域、返回值归一、预算常量、消息通道名 |
| `packages/common/online-openapi/src/logic-transpile.mjs` | TypeScript → JS：只去类型、语法错误与 `import`/`export` 明确拒绝；编译器由宿主注入 |
| `packages/common/online-openapi/src/logic-sandbox.mjs` | 浏览器执行器：`sandbox="allow-scripts"` 的 iframe、`input`/`api`/`log` 作用域、有界 postMessage |
| `packages/common/online-openapi/src/runtime/api-polling.ts` | 三层叠加：响应体 → 调用逻辑（可选）→ 节点 `script` / `path` |
| `packages/common/online-openapi/src/composables/use-api-library.ts` | 编辑器：保存前 `prepareLogic`、试运行草稿并回显变量表与日志 |
| `packages/biz/scada-ui/src/project-assets/api-logic.ts` | 组态宿主端口：单例沙箱、懒加载 `typescript`、身份变化时作废 |
| `ui/scripts/verify-api-library.mjs` | 浏览器验收：落库字段、试运行回显、编译失败不落库 |

## 验收命令

在 182 TeamCity 的隔离检出执行（本机只做静态核对）：

```bash
node --test studio/packages/common/online-openapi/test/logic.test.mjs
node --test studio/packages/common/online-openapi/test/api-content.test.mjs
node --test studio/packages/common/online-openapi/test/api-value.test.mjs
cd ui && npm run test:api-library:types && npm run test:api-library:browser
```

浏览器证据写入 `ui/artifacts/api-library/checks.json`。本机没有这些运行结果，当前只登记纯函数测试的通过。

## 明确不做

- 不做完整类型检查：编译只去类型，诊断交给编辑器里的 `ts.worker`；类型写错不会阻止保存。
- 不给沙箱网络、存储、Cookie、父窗口能力：要发请求只能用作用域里的 `api(code, variables)`，落点是宿主端口。
- 不允许 `import` / `export`：沙箱没有模块加载器，编译阶段就报中文原因。
- 不做断点、单步、调用栈这类调试器；排障靠 `log()` 与试运行回显。
- 不把逻辑放到图元上：逻辑属于接口资产，图元只声明 `path` / `script`。

规格见 [`api-call-logic.feature`](./api-call-logic.feature)。
