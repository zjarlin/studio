# 操作日志

壳内统一操作日志页，路由为 `/system/log/operate-log-page`。页面从
`/api/operation-logs/sources` 读取可用分类，并按插件 id 分 tab 查询，不再为每个插件复制一套日志页。

- 内置分类：登录日志、底座操作。
- 插件分类：标识与标题取插件制品（`manifest.json` 的 `id` / `name`），例如 `std-plugin-scada` 显示为「SCADA 画面工作台」；图标与排序可由插件通过 `registerOperationLogSource` 覆盖。
- HTTP 写请求：壳自动记录，来源绑定制品 id，插件无法用 URL 名称冒用其他分类；操作内容优先取插件标注的业务名（`x-std-operation`）或清单 `scopedActions`，不会把接口地址写进「操作内容」。
- 领域写操作：插件可用 `recordOperation` 补充；TTL 和过期清理由壳统一控制。
- 默认 TTL 为 30 天，可由宿主 `STD_OPERATION_LOG_TTL_DAYS` 调整。

该页依赖真实壳会话、数据库和已安装插件，未放静态截图，避免把模拟数据当成验收结果。
