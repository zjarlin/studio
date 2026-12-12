# 隧道门户功能包（`@zjarlin/tunnel-ui`）

把 182 宿主机上的「别名 + 内网端口 → `https://<别名>.<suffix>`」登记表搬进 Studio：
一条依赖、一个页面、三条只读接口。旧实现是 `aio` 仓库里的 `aio-plugin-tunnel`
（本来就是 TypeScript，缺的是 Cordis/Vue 形态与对外窄接口，不是语言迁移）。

## 为什么是「只读 + 复制命令」

一条登记会同时改 **Caddy 站点、dnsmasq 片段、证书与云 DNS**，失败要整体回滚并反向校验。
那套逻辑只有一份，住在宿主机 `/opt/aio-plugin-tunnel`（skill `aio-plugin-tunnel` 明写
「不要再起第二套发布实现」）。Studio 后端跑在容器里（`oven/bun:1.4.2-slim`），容器内
既没有 docker/caddy/dnsmasq，也访问不到 caddy admin —— 所以：

- **控制面**（Studio）：只读展示、筛选、三态诊断；
- **执行面**（182 宿主机）：真正的写动作，页面给「可复制的命令」而不是按钮。

真相源是 252 上 `aio` 库的 `portal.service` 表（schema 尚未改名成 `tunnel`，71 条登记，
`alias` 主键 + `data jsonb`）。控制面不做第二种投影，字段与 `/agent/state` 同形。

## 架构

```
浏览器  /#/infra/tunnel  ──→  aio-studio 容器（Bun/Elysia）
                                 └─ /admin-api/tunnel/{health,list,overview}
                                        └─ HTTP + x-tunnel-agent-token
                                             └─ 172.18.0.1:8121  (宿主机 systemd: aio-tunnel-agent)
                                                  └─ /opt/aio-plugin-tunnel/dist/cli.mjs agent
                                                       └─ portal.service + Caddy/dnsmasq 只读快照
```

- 引擎侧只开三条读接口（`src/tunnel/agent.ts`）：`/agent/health`（不校验令牌，只报进程活着）、
  `/agent/state`、`/agent/list`；另有 `/agent/relay`、`/agent/relay/status` 未在本页使用。
- 令牌缺席直接**拒绝启动**；比较是常量时间。云 AK/SK 不下发，`credentials` 只回
  `{file, configured}`。

## 三个后端运行期配置键（`@inject(ENV)` 的 `Env`）

| 变量 | 含义 | 缺省 |
| --- | --- | --- |
| `TUNNEL_AGENT_URL` | 宿主机 agent 基址，如 `http://172.18.0.1:8121` | 无 → `unconfigured` |
| `TUNNEL_AGENT_TOKEN` | 与 agent 的 `AIO_TUNNEL_AGENT_TOKEN` 一致 | 无 → `unconfigured` |
| `TUNNEL_AGENT_TIMEOUT_MS` | 单次请求超时 | **没有代码默认值**；`.env` / 部署注入 / 配置中心必须给正整数 |

前两项在 schema 里是可选键：没接引擎的部署（桌面单机、CI）是正常状态，不能因此起不来。
超时是所有部署都该给的普通运行期值，所以是必填键；缺键 / 非正整数值由 `env.get()` 当场抛错。
三个键都登记在 `config-center/shared/config.ts` 的 schema 里，读取点有补全与精确类型。

## 三态（`TunnelAvailability`）

| 值 | 含义 | 页面表现 |
| --- | --- | --- |
| `ready` | 引擎在线、令牌正确 | 概览卡 + 71 条登记表 |
| `unconfigured` | 没配 `TUNNEL_AGENT_*` | 正常页面 + 「未接入引擎」说明；**不报错** |
| `unreachable` | 配了但连不上/令牌错/5xx | 显示人话原因（如「隧道引擎拒绝了令牌」） |

`/tunnel/list` 与 `/tunnel/overview` 在不可达时**不抛 5xx**，返回 `health` 字段 + 空页 ——
否则「这台机器没接引擎」看起来像程序缺陷。只有 `/tunnel/health` 直接回 health。

## 页面

`frontend/views/tunnel/index.vue`，菜单组件键 `tunnel/index`，
`v-meta="{ parentName: '基础设施', name: '隧道门户', permission: 'infra:tunnel:read' }"`
→ 真实地址 **`/#/infra/tunnel`**。菜单与路由按同一个权限码裁剪；后端
`TunnelService.authorize()` 仍做最终校验。

!!! 直达 `/#/tunnel` 会被兜底路由踢回 `#/home`：菜单路径由父目录拼出来（`/infra` + `tunnel`）。

筛选状态全部落 URL（`q` / `visibility` / `sort` / `dir` / `page` / `pageSize`），刷新与复制链接
恢复同一视图。表格每行「复制命令」给的是宿主机上可直接执行的 `aio tunnel ...` 语句。

## 配置 schema 与设置中心

同一个插件还提供设置中心的「隧道门户」页签：

| 声明 | 落点 |
| --- | --- |
| 配置键清单 | `shared/settings.ts` 的 `TUNNEL_SETTING_FIELDS`（与 `backend/environment.ts` 的 Zod schema 键集合逐字一致） |
| 设置页 | `frontend/components/tunnel-settings/TunnelSettings.vue` |
| 注册 | `frontend/cordis-plugin.ts` 的 `TunnelSettingsContribution` + `ctx.di.contribute(SettingsTabContribution, …)` |
| 权限 | `TUNNEL_READ_PERMISSION = 'infra:tunnel:read'`，页面 `v-meta` 与后端授权共用 |

令牌与云凭据只在服务端读取；设置页只显示引擎 health 与快照里非机密的部分。
市场条目卸载时页签随 Fiber 一起回收。

## 市场条目与热插拔

`frontend/cordis-plugin.ts` 注册 `tunnel/portal`（`defaultEnabled: true`，`builtIn: false`），
`pages: ['tunnel/index']`。卸载后：

- 侧栏「基础设施 → 隧道门户」消失；
- 直达 `/#/infra/tunnel` 被弹回 `#/home` 并提示「这个页面已下线或不存在」。

## 目录

```
pages.ts                        页面入口（import.meta.glob('./frontend/views/**')）
shared/{models,service,api,index}.ts   契约：模型 / 服务抽象 / DI token
backend/controller/              /tunnel/{health,list,overview}
backend/service/                 engine-client（HTTP + 三态）/ engine-config（运行期读环境）/ tunnel-service
frontend/views/tunnel/index.vue  工作台（三态、概览卡、筛选表、复制命令）
tests/                           engine-config / route-query / engine-client
docs/prod-verify.mjs             生产浏览器验收（点侧栏入口，断言 URL 与内容）
docs/shots/                      验收截图
```

## 验收记录（2026-12-06）

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 单元测试 | `bun test studio/packages/biz/tunnel/tests/settings.test.ts` | 3 pass / 0 fail（设置字段 / 权限码 / 插件声明） |
| 单元测试 | `bun test studio/packages/biz/tunnel/tests` | 30 pass / 1 既有失败（`eden-client.test.ts` 的旧 `ui-kit` 路径，非本切片） |
| 包类型检查 | `bunx tsc -p studio/packages/biz/tunnel/tsconfig.json` | 0 |
| 宿主前端类型 | `bun run --cwd ui typecheck` | 0 |
| 页面目录 | `bun run --cwd ui verify:page-catalog` | 通过（`component=tunnel/index`） |
| 生产浏览器 | `node docs/prod-verify.mjs`（`zjarlin`） | `failures []`，`/#/infra/tunnel`，71 条（首屏 50 行） |
| 生产热插拔（卸载） | `PUT /system/runtime-plugin {id, options:{name, enabled:false, sort}}` | 侧栏入口消失、直达弹回首页 |
| 生产热插拔（装回） | 同上 `enabled:true` | 侧栏入口恢复、71 条正常 |

请求体必须是 `{id, options:{name, enabled, sort}}`：没有 `options` 时服务端语义是**删这一行**
（`entryChangeKind()` 的判据是 `options === undefined`），返回 200 但不生效 —— 2026-12-06 在
文件预览热插拔验收里踩过一次（见运维记录 §8.4）。

生产部署细节（agent systemd 单元、令牌文件位置、发行号）见
[`docs/operations-aio-studio-prod-182-20261206.md`](../../../../docs/operations-aio-studio-prod-182-20261206.md)。
