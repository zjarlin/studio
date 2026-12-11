# 浏览器认证插件

宿主直接依赖 `@zjarlin/system-auth` 后，DI 发现器装载 `./di`。插件在配置中心就绪后绑定应用会话、同步跨标签页身份变更，卸载时解除监听。存储键使用当前应用的 `appId`。

可信宿主使用 `./session`；旧页面通过 `./port` 消费宿主注入的窄接口；账号登录、登出、资料加载与菜单声明同步在 `./account`。带租户头、401 刷新与演示路由的请求策略在 `./request/transport`，由本包 `./di` 绑定到 `HOST_REQUEST_CLIENT`。图元沙箱不装载 `./session` 或 `./di`，也不接收访问令牌。权限规则由 `system-permission` 管理。

宿主和夹具从 `@zjarlin/system-auth/shared` 导入 `HOST_AUTH` 与 `type HostAuthPort`。只导入契约不会装配认证或读取浏览器存储；键保持为 `Symbol.for('host:auth')`，与既有 Cordis 服务同名。

## 后端半边

`backend/` 里的认证实现按「契约 / 编排 / 持久化 / 路由」四层命名，不出现 `*Store`：

| 文件 | 类型 | 职责 |
| --- | --- | --- |
| `backend/types.ts` | `AuthRepository` 等契约 | 用户快照、资料与密码写回、`PasswordVerifier` / `PasswordHasher` 端口、`AuthConfig` |
| `backend/service.ts` | `AuthenticationServiceImpl` | 登录/刷新/注销、资料与改密编排、权限快照 |
| `backend/service/auth-sms.ts` | `AuthSmsService` | 三条短信认证端点（发码 / 验证码登录 / 重置口令）：判据、事务边界、落库 |
| `backend/database-repository.ts` | `DatabaseAuthRepository` | ts-grm 读端口（`db.queries()` 五张有模型的表 + `db.selects()` 四张边表；写侧走 `saveNamed`） |
| `backend/fixture-repository.ts` | `FixtureAuthRepository` | 进程内单用户夹具 |
| `backend/password.ts` | `PasswordPort` + `lenientVerifier` | **只有端口**，不含 BCrypt 实现（见下） |
| `backend/bun-password.ts` | `BunPasswordHasher` / `BunPasswordVerifier` | Bun 的 BCrypt 实现，走 `./bun-password` 子路径导出 |
| `backend/context.ts` | 纯函数 | 租户头解析、调用上下文构造、`bearerToken` |
| `backend/context-resolver.ts` | `createRequestContextResolver` | 把 `JwtTokenService` 接到适配层的 `SystemRequestContextResolver` 上 |
| `backend/route.ts` | `authRouteApp` / `profileRouteApp` / `captchaRouteApp` | 旧协议端点，用 `defineRouteApp`（内部 `new Elysia()`）表达 |
| `backend/bootstrap-password.ts` | `ensureBootstrapAdminPassword` | 启动门禁：只替换仍处于公开种子状态的 admin 密码 |

认证是复杂业务：Service 注入 Repository，Repository 只做数据访问，不判断权限。

### 两条认证通道：口令与短信

`AuthenticationServiceImpl` 只做口令那一侧的编排；三条短信端点（`/system/auth/send-sms-code`、
`/sms-login`、`/reset-password`）在 `AuthSmsService` 里，两者共用**一份**令牌签发
（`AuthenticationServiceImpl.issueFor()`）—— 另起一份会让「注销之后短信签发的令牌仍有效」。

三样东西**不要合并进 `AuthenticationServiceImpl`**：验证码的频率与每日上限
（`SmsCodeStore`，`system-sms` 包）、事务边界（每条短信方法各开一个 `db.transaction()`，
失败时 `used` 要回滚）、请求体通道（三条走 `receiveJsonBody`，与同 app 内四条老端点的
`receiveObjectBody` 不同）。判据次序与实测出处见 `backend/service/auth-sms.ts` 的文件头。

### 为什么口令实现不在这个包里

`Bun.password` 是宿主运行时的全局。本包的后端半边也会被前端构建图与契约测试加载
（`platform-http` 的 `defineRouteApp` 固定 `aot: false`，就是为了让同一个 app
既能挂 `Bun.serve`、也能在没有 socket 的宿主里当处理器跑）。`Bun` 在那里是
`undefined`，编译期看不出来，只有那条分支被真的执行时才炸 —— 而它恰好是登录入口。

所以本包只声明端口，`BunPasswordVerifier` / `BunPasswordHasher` 放在
`backend/bun-password.ts`，从**独立子路径** `@zjarlin/system-auth/bun-password`
取用（不随 `./backend` barrel 出现在每个消费者的依赖图里）；装配方按运行时注入，
换运行时（wasm / 纯 JS）时本包一行不改。
`lenientVerifier`（把「摘要格式非法」收敛成 `false`）留在本包：那是 JVM 的**协议语义**
（`BCrypt.verifyer().verify()` 对非法格式返回 `verified = false`），不是某种库的性格。

### 菜单 `path`：库里怎么存就怎么给

`system_menu.path` 的两种写法各自承载语义，**不要在读取路径上归一化**（补前导斜杠 /
拼父级路径都算归一化）：

| 行 | 语义 | 例 |
| --- | --- | --- |
| 顶层菜单（`parent_id` 为空或 0） | 绝对地址 | `/home`、`/system` |
| 子级菜单 | 相对父级的一段 | `user`（父级 `/system` → `/system/user`） |

拼父级是**前端**的事（`@zjarlin/navigation/catalog.mjs` 与 `ui/src/host/routing/index.ts`
的 `resolvePath(parentPath, path)`：绝对路径原样用，相对路径拼父级）。服务端一旦提前拼接，
前端会认为「它自己就是绝对地址」，`/system/user` 直接退化成 `/user`。

2026-11-22 实测过的后果：原来这里有一层 `normalizeRootPath()` 给相对路径补斜杠，
空库首启后「物联网概览」（库里 `home`、父级 `/iot`）返回成 `/home`，与根级
`scada/home/index` 撞车，宿主路由判「多个菜单使用同一路径，已停用该地址」，
**首页在两侧都不挂载**、登录后落到个人中心。生产实例与 Kotlin 基准都返回相对路径。

回归用例在 `tests/database-repository.test.ts`，断言落在「前端最终会拼出哪个地址」上
而不是「树里那个字符串」上 —— 补斜杠类改写只有在前者才会变红。

### 路由为什么在功能包里

端点写在 `backend/route.ts`，不是 `system-api/backend/legacy-app.ts` 里的
`if (method === 'POST' && path === '/system/auth/login')`：

- 端点表由 `app.routes` 反查，不存在「声明了没实现」或「实现了忘了声明」；
- 匿名访问由 `detail: { anonymous: true }` 在**注册那一行**声明，适配器据此走
  `anonymous()` 而不是 `authenticated()`，不需要第二份「哪些路径是公开的」清单；
- `/system/captcha/{get,check}` 在 JVM 上四种方法全 404（没有这条路由），
  所以这里**一个字都不写** —— 用 `reserved` 补进去会变成 405，与 JVM 分叉。
