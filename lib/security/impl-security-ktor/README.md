# Security Starter

Maven 坐标：`site.addzero:starter-security`

该模块统一安装 JWT 身份认证、REST operation 权限判断、租户上下文校验、登录、注销与刷新令牌路由和
WebSocket 令牌校验，并提供注册及短信认证 Controller。宿主可通过
`AuthenticationRequestVerifier` 注入任意认证前二次校验；未注入时不执行额外校验。
行为验证码的生成、路由和缓存由 `site.addzero:starter-captcha` 作为可选实现提供。
宿主安全配置统一通过 `SecurityConfigSpi` 暴露，业务身份实现通过 `UserAuthenticator` 等 SPI 注入。
同一次登录签发的访问令牌与刷新令牌共享会话；注销后统一拒绝该会话的两个令牌，宿主缓存可持久化撤销记录。
受保护路由始终从 Bearer token 建立真实用户身份；开发环境可关闭 REST operation 权限校验，
但不会注入固定管理员或允许匿名访问。
