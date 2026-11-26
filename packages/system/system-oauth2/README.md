# OAuth2 管理页面包

包名 `@zjarlin/system-oauth2-ui`：OAuth2 客户端、访问令牌与第三方登录（社交客户端/社交用户）页面。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| OAuth2 客户端（列表页） | [frontend/views/system/oauth2/client/index.vue](frontend/views/system/oauth2/client/index.vue) | `system/oauth2/client/index` |
| 客户端表单 | [ClientForm.vue](frontend/views/system/oauth2/client/ClientForm.vue) | 无（列表页弹窗） |
| OAuth2 令牌（列表页） | [frontend/views/system/oauth2/token/index.vue](frontend/views/system/oauth2/token/index.vue) | `system/oauth2/token/index` |
| 社交客户端（列表页） | [frontend/views/system/social/client/index.vue](frontend/views/system/social/client/index.vue) | `system/social/client/index.vue` |
| 社交客户端表单 | [SocialClientForm.vue](frontend/views/system/social/client/SocialClientForm.vue) | 无（列表页弹窗） |
| 社交用户（列表页） | [frontend/views/system/social/user/index.vue](frontend/views/system/social/user/index.vue) | `system/social/user/index.vue` |
| 社交用户详情 | [SocialUserDetail.vue](frontend/views/system/social/user/SocialUserDetail.vue) | 无（列表页弹窗） |

- 令牌页是只读的：按客户端编号、用户编号、过期时间筛选，不能建令牌，只能看。
- 社交两页在平台种子里登记的 `component` **带 `.vue` 后缀**（`system/social/client/index.vue`），
  与本包其它页不一致；改菜单时别顺手去掉后缀，否则要和这里的 `v-meta` 对齐后再改。
- 社交用户详情把 `rawTokenInfo` / `rawUserInfo` 以只读 textarea 展示，属于敏感信息页，
  权限码是 `system:social-user:query`。

## 入口与依赖

[pages.ts](pages.ts)：`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')`。
`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@ui-kit/system-services`、`@zjarlin/ui-kit`
（`@ui-kit/host`、`@ui-kit/components/image-viewer`、`@zjarlin/ui-foundation/{enum/constants,time/format-time}`）。

接口子路径：`@ui-kit/system-services/system/oauth2/client`（`/system/oauth2-client/*`）、
`.../system/oauth2/token`（`/system/oauth2-token/*`）、`.../system/social/client`（`/system/social-client/*`）、
`.../system/social/user`（`/system/social-user/*`）。
后端 `studio/lib/system/oauth2` 只有 `/system/oauth2-client`、`/system/oauth2-token` 与开放端点
`/system/oauth2/**`；**本仓没有社交客户端/社交用户控制器**，两页的 `/system/social-*` 接口会 404。

## 装配方式

由后端菜单 `component` 解析到本包页面，宿主只安装依赖、不写第二份路由表。
由于社交两页无后端支持，应用侧 `V20261031_120000__disable_unsupported_menus.sql`
把它们（连同邮件、短信、公告、地区等）一并停用；要用需先补后端 Controller 再启用菜单。

## 验证

```bash
cd ui && npm run typecheck
```

本包没有 `test` 脚本，验证随宿主：`cd ui && npm run typecheck` 本地可跑，生产打包在 182 TeamCity 执行。
