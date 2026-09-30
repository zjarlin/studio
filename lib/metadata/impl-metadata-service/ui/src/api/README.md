# Studio 元数据协议客户端

`studioMetadata.ts` 封装 `${VITE_BASE_URL}/studio/api/lowcode/**` 协议，成功码为 `0`，与宿主后台的 `/admin-api` 前缀和 `200` 成功码不同。

访问令牌通过宿主 `@/utils/auth` 的 `getAccessToken()` 获取；页面不自行登录、不保存密码。`metadataTypes.ts` 与后端 `site.addzero.studio.contract` 契约保持一致。
