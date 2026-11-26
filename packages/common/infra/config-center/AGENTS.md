# Config Center Agent 使用指南

## 职责边界

本包是「运行期应用配置」的唯一前端实现，供所有 Vue 3 + Vite 管理后台宿主复用。

本包同时自治提供配置中心 Cordis 插件：`./di` 导出注解注册的
`ConfigurationCenterCompiletimePlugin`。它使用宿主注入的启动参数和平台适配创建 `host:configuration`、
初始化运行期配置、监听会话修订并在 Fiber 卸载时释放资源。宿主只提供
`ConfigurationCenterInput`，不能再在 `ui/src` 里维护 `HostConfigurationRuntime` 或手工安装配置服务。

它做三件事：解析构建期变量、按超时拉一次后端配置、把结果按**白名单**收敛成稳定形状。
它**不做**：不 import `vue` / `element-plus` / 任何宿主代码（响应式由宿主自己决定）、
不判断「谁能看」（角色门控在宿主）、不写 localStorage、不发第二次请求。

**不要**在宿主里另写一份 `fetch('/system/app-config')` 或再实现一遍字段校验：白名单不一致时
会出现「后端改了 logo，这个主题生效那个主题不生效」这类无法复现的问题。

## 构建期 vs 运行期（改动前先看这条）

| 进 `VITE_*`（构建期） | 走后端（运行期） |
|---|---|
| `appId`、`basePath`、`dataMode` 等构建覆盖；公开启动默认值来自宿主的 `public/runtime-config.js` | 业务 `apiBase`、标题、logo、主题色、locale、页签/页脚、`login`、`devtools` |

判据是「浏览器发出任何请求之前是否必须已知，或者是否决定产物结构」。
新增字段时先问这句；答「否」就必须走后端，否则等于把运营改动变回发版改动。

## 真实依赖入口

- 裸入口与类型：`@zjarlin/config-center`（`frontend/index.ts`）。
- 插件入口：`@zjarlin/config-center/di`；由宿主依赖发现器显式导入，不扫描源码目录。
- 共享契约与 token：`@zjarlin/config-center/shared`，包括 `HOST_CONFIG`、`HOST_CONFIGURATION`、`CONFIGURATION_CENTER_INPUT`、
  `ConfigurationCenterInput`、`SettingsPersistencePort`、`ConfigurationCenterRuntime` 和 `ConfigurationCenterService`。
- 子路径：`@zjarlin/config-center/frontend/*`（例如 `frontend/env.ts` 供 `vite.config.ts` 复用同一套解析）。
- `package.json` 只声明 Cordis 与 `@zjarlin/cordis-ext` 这两个插件基础依赖，不产出 `dist/`（源码直出）。

## 契约

- 端点：`GET <apiBase><runtimeConfigPath>`，默认 `/system/app-config`，匿名可访问。
- 响应：**裸 JSON 对象**（也接受平台统一包络 `{ code, data, msg }`，取 `data`）。
  **包络必须按 `code === 0` 判定**，不能只看「有没有 `data` 键」：这块平台的鉴权失败与未知路由
  也回 HTTP 200 + `{"code":401,"data":null}`，只看 `data` 会把「端点没部署」误报成「远端配置已加载」。
- 键集合：由宿主传入的 `defaults` 决定。**漏写的键后端下发了也不生效**，这是有意的白名单。
- 类型不符（`showTagsView: "false"`）一律落回默认值，绝不让脏配置把整页搞崩。
- 失败语义：超时（默认 4000 ms）、非 2xx、响应体不是对象、包络 `code !== 0` → `source === 'fallback'`，
  `value` 全部是默认值，`load()` 不抛异常。宿主只负责 `console.warn`。

## 验证

```bash
node --test studio/packages/common/infra/config-center/tests/config-center.test.mjs
```

在仓库根执行；不依赖 `node_modules`。

## 后端环境键值

- `@zjarlin/config-center/backend` 注册 `DatabaseConfigCenter`，注入 `GRM_DB` 从 `infra_config(category = env)` 实现 `ConfigCenterService.getEnv(key)`。
- 写入继续复用 system-foundation 的 `/infra/config` CRUD，配置中心包不复制写协议。
- 数据库连接键只能作为下次启动配置保存；业务库连接建立前不能读取同一库里的配置中心。
