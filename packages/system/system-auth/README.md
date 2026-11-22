# 浏览器认证插件

宿主直接依赖 `@zjarlin/system-auth` 后，DI 发现器装载 `./di`。插件在配置中心就绪后绑定应用会话、同步跨标签页身份变更，卸载时解除监听。存储键使用当前应用的 `appId`。

可信宿主使用 `./session`；旧页面通过 `./port` 消费宿主注入的窄接口。图元沙箱不装载 `./session` 或 `./di`，也不接收访问令牌。权限规则由 `system-permission` 管理。

宿主和夹具从 `@zjarlin/system-auth/shared` 导入 `HOST_AUTH` 与 `type HostAuthPort`。只导入契约不会装配认证或读取浏览器存储；键保持为 `Symbol.for('host:auth')`，与既有 Cordis 服务同名。

## 后端半边

`backend/` 里的认证实现按「契约 / 实现 / 持久化」三层命名，不出现 `*Store`：

| 文件 | 类型 | 职责 |
| --- | --- | --- |
| `backend/types.ts` | `AuthRepository` | 用户快照、资料与密码写回、持久会话 |
| `backend/service.ts` | `AuthenticationServiceImpl` | 登录/刷新/注销、资料与改密编排、权限快照 |
| `backend/database-repository.ts` | `DatabaseAuthRepository` | PostgreSQL / SQLite 参数化 SQL 实现 |
| `backend/fixture-repository.ts` | `FixtureAuthRepository` | 进程内单用户夹具 |
| `backend/context.ts` | `AuthenticationContextResolver` | 每请求回查会话，注销/禁用/改密后旧令牌失效 |

认证是复杂业务：Service 注入 Repository，Repository 只做数据访问，不判断权限。宿主按自己的请求协议装配这两者（本仓宿主在 `backend-ts/src/features/auth/`）。
