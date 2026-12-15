# 运行期插件注册表

这是 `@zjarlin/plugin-market` 的可选后端持久化适配器。装入宿主后，市场启动时读取
`runtime_plugin`，安装或卸载成功后通过 `/system/runtime-plugin` 写回；没有装入时市场
保持纯内存行为。

- [使用指南](./AGENTS.md)
- [共享契约](./shared/index.ts)
- [Controller](./backend/controller/plugin-registry-controller.ts)
## 外部插件市场

在部署运行环境中设置 `PLUGIN_MARKET_INDEX_URL`（可信 HTTPS 索引，留空只恢复本地制品）、`PLUGIN_MARKET_INTERVAL_MS=300000`（至少 10000）和 `PLUGIN_MARKET_SAFE_MODE=false`。三个键只能在启动时配置。安全模式跳过装载和检查，保留管理员停用、卸载能力。先应用宿主迁移：PostgreSQL `V20270164_100000` / SQLite `V20270165_100000`。

索引为静态 JSON，例如 `{"plugins":[{"id":"std-plugin-example","version":"1.0.0","path":"releases/example-1.0.0.stdplug","sha256":"<整包的64位小写十六进制摘要>"}]}`。先发布不可变 ZIP，再更新索引；文件相对于索引目录，不允许重定向。可选 `name` 和 `description` 用于未安装时的卡片。相同 ID 选取最大的三段数字正式版，不可复用版本号替换内容。

ZIP 根目录的 `manifest.json` 示例：

```json
{"schemaVersion":1,"hostApi":1,"id":"std-plugin-example","version":"1.0.0","name":"示例","publisher":"example","entry":{"backend":"backend/index.mjs","frontend":"frontend/index.mjs"},"requires":[],"optional":[]}
```

至少提供一个入口，每端自包含单文件 ESM，默认导出 Cordis 插件，资源用 `ctx.effect` 回收。当前不支持相对模块、SQL 迁移和分块加载。浏览器需允许 `blob:` 模块。索引上限 1 MiB、制品 16 MiB、解压 32 MiB、256 项、清单 64 KiB。制品不验签，市场发布者等同于后端代码部署者，只能使用受控来源。

接口前缀 `/system/runtime-plugin`：登录后 `GET /catalog`，按 `id` 和 `sha256` 请求 `GET /frontend`。仅平台管理员可 `POST /installation`，请求 `{"id":"std-plugin-example","action":"install"}`，操作还可为 `disable` 或 `uninstall`。后端单进程串行执行，启动从库恢复后立即检查，后续每轮结束后计时。浏览器每 30 秒同步一次。停用保留跟踪，卸载只删除安装关系，历史包仍占用数据库空间。
