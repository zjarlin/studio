# OAuth2 授权管理

Maven 坐标：`site.addzero:system-oauth2`

OAuth2 客户端通过 Models 元数据配置 Ktor CRUD 路由。访问令牌开放管理端分页和按令牌撤销接口；令牌签发、校验、撤销和授权确认使用手写 Ktor 路由。刷新令牌、授权码和批准记录仅作为协议运行时持久化模型，不开放通用 CRUD。
OAuth2 用户资料接口使用 Ktor Bearer 认证现有 opaque access token，并分别校验 `user.read` 和 `user.write` scope。
