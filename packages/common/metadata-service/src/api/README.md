# Studio 元数据协议客户端

`studioMetadata.ts` 封装 `${VITE_BASE_URL}/studio/api/lowcode/**` 协议，成功码为 `0`，与宿主后台的 `/admin-api` 前缀和 `200` 成功码不同。

访问令牌由宿主注入：包内只声明 `configureMetadataAccessToken(() => token)` 契约，不 import 宿主鉴权实现；页面不自行登录、不保存密码。宿主启动时（`ui/src/main.ts`）用 `getAccessToken` 完成注入。`metadataTypes.ts` 与后端 `site.addzero.studio.contract` 契约保持一致。
