# Std Studio Plugin SDK

独立开发入口模板 `templates/start.ts` 随插件检入为 `scripts/start.ts`，安装前仅使用 Bun 和内置模块。插件在根 `package.json` 配置数字 `devPort`，`predev` 运行 `bun --no-install scripts/start.ts --prepare`，`dev` 运行 `bun --no-install scripts/start.ts`。安装与加载分进程执行，避免依赖尚未就绪时由全局缓存解析 Vite。模板不需要运行时访问 SDK 源码仓库。

`http` 回调第二参数 `Principal` 来自底座会话，包含 `user`、`tenant` 和 `role`。旧底座可能不提供角色，插件对缺失或未知角色应拒绝授权。跨插件调用需透传会话身份，不能用客户端参数构造身份。

SDK 源码位于 Studio monorepo 的 `packages/plugin-foundation/std-plugin-sdk`，与底座共享提交。发布前执行 `bun test tests`；发布通过 GitHub OIDC Trusted Publishing 工作流完成，不保存 npm 长期 token。递增 `package.json` 版本并推送 `plugin-sdk-v<版本>` tag 后，工作流会在独立目录验证并发布。只发布 SDK 的 `*.js`、`*.d.ts` 和 `README.md`，不发布插件和宿主源码。

可选静态资源放入 `dist/assets/`，文件名主体仅允许 1 至 128 个 ASCII 字母、数字、下划线或连字符，扩展名可用 `svg`、`glb`、`png`、`webp`、`jpg`、`woff2`、`wasm`。前端用 `new URL('./assets/pump.glb', import.meta.url)` 获取当前版本的资源。全部文件最多 256 个，展开后总计不超过 96 MiB，压缩后不超过 32 MiB。插件停用后资源地址失效。

根入口提供 `definePlugin` 和 `defineManifest`，`/frontend` 提供页面与插槽贡献，`/backend` 提供数据库和受鉴权的 HTTP 注册。使用的服务必须列入插件的 `inject`。插件与宿主同进程运行，只允许可信发布者。

后端领域工具通过 `std:agent-tools` 接入：插件声明 `inject: ['std:agent-tools']`，在 `apply` 里调用 `registerAgentTool(ctx, { name, description, parameters, execute(args, { userId, tenantId, roles }) })`；生命周期随 Cordis Fiber 回收。

领域服务需要同时提供给页面助手和外部 MCP 客户端时，用 `/tooling` 的 `@Tool` / `@Resource` 在自己的服务方法上声明能力，再把服务实例注册到 `ToolRegistry`。注册表从同一个实例生成工具描述符、Pi 适配器与 MCP 响应，不维护第二份工具名清单，也不读取数据库或绑定某个插件。参数契约是显式 JSON Schema，工具名由 capability id 稳定派生；标签用于按业务场景裁剪，不改变能力是否存在。装饰器同时兼容旧式 `experimentalDecorators` 与 TypeScript 标准方法装饰器，服务实例仍只在该实例注册进 `ToolRegistry` 后生效。`createMcpHandler` 只接收认证后的调用上下文和注册表，适配器本身不判断权限。

页面助手通过 `std:page-agent` 服务接入：插件声明 `inject: ['std:page-agent']`，在 `apply` 里调用 `registerPageAgent(ctx, { id, prompt, getContext, tools })`。`prompt` 是当前页面的提示词 getter，`tools` 是白名单（`name/description/parameters/execute`）；注册随 Cordis Fiber 回收。

`definePlugin` 不另造插件模型：参数类型就是 Cordis 的 `Plugin`（函数、类或 `{ apply }` 对象均可），`apply(ctx)` 拿到的是 Cordis `Context`，`inject`、`ctx.effect`、`ctx.on`、`ctx.get` 等用法与宿主一致。`/frontend` 与 `/backend` 的声明通过 Cordis 模块扩展补齐宿主服务类型：`std:layout`、`std:page-agent`、`std:devtools`、`std:auth`、`std:permission`、`std:lowcode`、`std:db`、`std:http`、`std:operation-log`、`std:agent-tools`、`std:departments`。

跨插件读取低代码能力与身份信息统一走 SDK 抽象，不要直接 import 低代码插件：`lowCodeService(ctx).get(资源编码)` 返回 `list / get / create / update / remove / metadata` 资源服务；同一服务还提供 `session()`、`listUsers()`、`listDepartments()`、`listDepartmentMembers()`。前端可直接 `ctx.get('std:auth')` 或 `auth(ctx)` 读取当前登录态；权限码必须读取宿主中性的 `std:permission`（`can(code)` 与只读快照），不要从登录主体的私有字段推断。后端资源服务的方法显式接收当前请求 `principal`，插件未安装时用 `ctx.get('std:lowcode')` 判断，不把低代码插件写成硬依赖。

`registerPage` / `registerSlot` 是 `ctx.effect(() => ctx.get('std:layout')!.register(...))` 的薄封装；需要更直接的控制时可直接使用 `std:layout` 服务，生命周期语义相同。`registerPage(ctx, page)` 的页面可带 `menu` 声明菜单层级与权限（`PageMenu`）：页面名称与图标仍取 `title` / `icon`，`menu.parentName` 是父级中文名（数组表示多级目录，与宿主已有目录同名时直接挂上去），`menu.parent` 是父级菜单路径，`menu.path` 缺省为父目录路径 + 页面 `id`，另有 `order` / `hidden` / `permission`。宿主把这份声明并入与 `v-meta` 同形的菜单目录，插件页面因此能和源码页面共用菜单树与角色授权；省略 `menu` 时仍是根级页面。页面的受控按钮 / 操作项写 `actions: [{ id, name, permission, order, hidden }]`：`id` 是页内稳定标识，`name` 给管理端展示，`permission` 是权限码（多个用换行分隔，与 `v-meta` 一致）；宿主把它们同步成页面的 `type: 3` 子行，角色授权即可按码勾选。省略 `actions` 时页面没有可分配权限的按钮。


前端插件共用宿主的同一个文档，不通过 SDK 读取宿主设置对象。宿主负责把外观配置投影到 `document.documentElement`：明暗二选一写入 `html.dark` 或 `html.light`，颜色读取宿主公开的 CSS 变量。插件不得再维护一套开关或把“没有 `dark`”解释成深色；需要跟随画布重绘的 JavaScript 应监听 `html` 的 class 变化。这样主题切换没有第二份状态，Element Plus 与插件中的 teleported 弹层也使用同一套令牌。

```js
import { definePlugin, http } from '@zjarlin/plugin-sdk/backend'
export default definePlugin({
  name: 'std-plugin-example', inject: ['std:http'],
  apply(ctx) { http(ctx, '/example', (_, principal) => Response.json({ tenant: principal.tenant })) }
})
```

把每端打包成自包含的 `.mjs`，入口使用默认导出。制品目录的 `manifest.json` 示例：

```json
{"schemaVersion":1,"hostApi":1,"id":"std-plugin-example","name":"Example","version":"1.0.0","publisher":"example","entry":{"backend":"backend/index.mjs"},"requires":[],"optional":[]}
```

支持独立操作授权的后端插件可在清单声明 `"scopedOperator": true`。管理员可将该插件的全部 HTTP 操作权限授予指定租户的只读账号；处理器收到本次请求的有效 `principal.role`。不按 URL 前缀授权，不改变整个会话的基础角色。聚合其他插件数据的入口不得将本插件的操作权限当作其他插件的操作权限；未完成跨插件授权核对的聚合入口不要声明此字段。同进程插件必须来自可信来源。

需要单独授权时，在有后端入口的清单中加入以下字段。已有整插件授权仍然有效；仅需确认告警的账号只分配 `alert-ack`，不要再授予整插件操作权限。

```json
{
  "scopedOperator": true,
  "scopedActions": [
    { "code": "alert-ack", "name": "确认告警", "requests": ["POST /iot/alerts/acknowledge"] }
  ]
}
```

`scopedActions` 可省略，声明时为 1 至 64 项。操作码以小写字母开头，后续允许小写字母、数字和短横线，最长 64 位，插件内唯一；名称去除首尾空白后为 1 至 64 个字符。每项列出 1 至 128 个请求，方法限 `POST`、`PUT`、`PATCH`、`DELETE`，后接一个空格和精确路径，合计不超过 256 个字符。每段路径仅用英文字母、数字、下划线和短横线，不写 `/api/plugins` 前缀、查询串和通配符。一个方法与路径组合只能归属一个操作。

`principal.actions` 是当前插件对只读账号生效的操作码列表，缺失时不推断授权。界面可以按权限控制按钮，但前端显隐不能替代服务端鉴权。后端仍须核对租户和资源权限，不要用同一请求通过不同参数分派权限不同的操作。

在插件仓库执行 `bun run std-plugin-pack dist`，原子生成 `.stdplug` 并输出摘要。`requires` 为自动安装的强依赖；`optional` 只声明协作关系。SDK 本身用 `bun install --frozen-lockfile` 和 `bun run test` 验证。

## 操作日志贡献

插件声明 `inject: ['std:operation-log']` 后，可在壳的操作日志页贡献一个 tab。tab 的标识与标题由宿主固定为插件制品
（`manifest.json` 的 `id` / `name`），插件只声明图标和排序，不能改名成其他插件或内置分类：

```js
import { recordOperation, registerOperationLogSource } from '@zjarlin/plugin-sdk/backend'

registerOperationLogSource(ctx, { icon: 'document', order: 100 })

await recordOperation(ctx, principal, {
  action: '保存配置',
  target: '配置 42',
  bizId: '42',
  detail: { changed: ['timeout'] },
})
```

壳自动记录插件的 HTTP 写请求，并按制品 id 归到对应 tab；`recordOperation` 用于补充不能被 HTTP 写请求覆盖的领域写操作。插件不要传请求头、密码、令牌或完整请求体到 `detail`。来源、TTL 和物理清理都由宿主控制，默认 30 天，不能由插件关闭过期。

### 写请求的业务操作名

日志里的「操作内容」是给人看的业务名称，不写接口地址。壳按以下顺序取名：

1. 响应头 `x-std-operation`：值是 `encodeURIComponent(操作名)`，由插件用 `withOperationLog(response, '保存设备')` 标注；
2. 清单 `scopedActions` 中命中的请求（例如 `PUT /iot/scada-asset/device`）；
3. 壳的中文兜底（「修改插件数据」等）。

高频只读或已自行记录领域动作的接口用 `skipOperationLog(response)` 标记（头值 `-`），壳不会重复记录。壳解码并取走该头，不会把它返回给浏览器。

```js
import { skipOperationLog, withOperationLog } from '@zjarlin/plugin-sdk/backend'

if (key === 'PUT device') return withOperationLog(Response.json(saved), '保存设备')
if (key === 'POST web-serial/samples') return skipOperationLog(Response.json(samples))
```

## 制作与部署

在仓库根目录执行 `bun make`，生成 `<id>-<version>.stdplug`，然后运行 `bun run deploy`。Bun 1.4.5 将 `bun deploy` 保留为内置命令。修改已发布内容必须同时递增 package.json 和 manifest.json 的版本；本地允许重新制作，底座拒绝同版本不同摘要。

在不提交的 .env 配置 STD_STUDIO_URL 和 STD_STUDIO_PASSWORD，或用环境变量注入。推荐 HTTPS，HTTP 只用于可信内网。SDK 用管理员会话向目标底座上传已经制作的文件并核对回执，回执确认入库后删除本地 `.stdplug`，失败时保留；不直接连接现场数据库。首次入库后在市场点击安装；已安装版本自动升级。离线交付同一份文件，强依赖的包也要随附。

独立开发使用 STD_DEV_DATABASE_URL，支持 sqlite:.local/dev.sqlite（默认）或 postgresql://user:password@host:5432/dev。请使用隔离开发库。生产使用底座注入的 std:db，不读取开发库配置。私有 tgm-ext 运行包仅供开发宿主使用，不装入插件制品。

插件 scripts.make 使用 bun run build && bun run std-plugin-pack dist --project；scripts.deploy 使用 bun run std-plugin-deploy。私有运行包由维护者执行 bun scripts/runtime.ts <tgm-ext 包目录> <输出文件.mjs> 构建，传入 /host 的 openDatabase(url, runtime)，不随公共 SDK 发布。
