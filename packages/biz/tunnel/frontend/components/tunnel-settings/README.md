# TunnelSettings

设置中心的「隧道门户」页签。

- 字段清单来自 `shared/settings.ts` 的 `TUNNEL_SETTING_FIELDS`，与
  `backend/environment.ts` 的 `TunnelEnvironmentSchema` 同一份键集合（有测试对照）。
- 实际值只在后端 `Env` 读取；令牌与云凭据不下发浏览器。
- 引擎健康与快照来自 `/admin-api/tunnel/overview`，需要 `infra:tunnel:read`。
- 页签由隧道插件的 `./cordis-plugin` 贡献；卸载市场条目后页签随之回收。
