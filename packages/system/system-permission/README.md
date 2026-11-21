# 页面权限插件

`@zjarlin/system-permission/cordis-plugin` 从 `host:auth` 和 `host:configuration` 读取身份快照与运行模式，向页面提供 `host:permission`、Vue 权限指令和模板方法。没有绑定权限服务时，`./gates` 默认拒绝受限操作。

`./shared` 的 `createPermissionChecks()` 是纯函数：宿主和图元沙箱共用同一套权限码、角色与通配规则。沙箱只传角色和权限快照，不依赖浏览器会话模块。前端判断只控制显示，不能替代后台鉴权。
