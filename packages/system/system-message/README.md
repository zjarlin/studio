# 消息中心页面包

包名 `@zjarlin/system-message-ui`：通知公告、站内信模板、站内信消息（管理端）与「我的站内信」。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 公告管理（列表页） | [frontend/views/system/notice/index.vue](frontend/views/system/notice/index.vue) | `system/notice/index` |
| 公告表单 | [frontend/views/system/notice/NoticeForm.vue](frontend/views/system/notice/NoticeForm.vue) | 无（列表页弹窗） |
| 站内信模板（列表页） | [frontend/views/system/notify/template/index.vue](frontend/views/system/notify/template/index.vue) | `system/notify/template/index` |
| 模板表单 / 测试发送 | [NotifyTemplateForm.vue](frontend/views/system/notify/template/NotifyTemplateForm.vue) / [NotifyTemplateSendForm.vue](frontend/views/system/notify/template/NotifyTemplateSendForm.vue) | 无（列表页弹窗） |
| 站内信消息（列表页） | [frontend/views/system/notify/message/index.vue](frontend/views/system/notify/message/index.vue) | `system/notify/message/index` |
| 消息详情 | [NotifyMessageDetail.vue](frontend/views/system/notify/message/NotifyMessageDetail.vue) | 无（列表页弹窗） |
| 我的站内信（下钻页，`hidden`） | [frontend/views/system/notify/my/index.vue](frontend/views/system/notify/my/index.vue) | 无独立菜单（`/system/notify/my`） |
| 我的消息详情 | [MyNotifyMessageDetail.vue](frontend/views/system/notify/my/MyNotifyMessageDetail.vue) | 无（列表页弹窗） |

- 模板列表页的路由记录名是 `NotifySmsTemplate`（取 `defineOptions({ name })`，历史命名，实际是站内信模板），
  别按名字去 `system-sms` 找。
- 公告表单要选可见角色（`system/role` 的 `getSimpleRoleList`）；测试发送要选接收用户
  （`system/user` 的 `getSimpleUserList`），这是本包唯一跨域引用的两处接口。
- 「我的站内信」走 `my-page` / `update-read` / `update-all-read` / `get-unread-count`，
  与管理员侧的 `page` 是同一份 `@ui-kit/system-services/system/notify/message`。

## 入口与依赖

[pages.ts](pages.ts)：`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')`。
`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@ui-kit/system-services`、`@zjarlin/ui-kit`。

接口子路径：`@ui-kit/system-services/system/notice`、`.../system/notify/template`、
`.../system/notify/message`，另加 `.../system/role`、`.../system/user` 各一处。
后端 `studio/lib/system/message` 的 `routeKey`：`/system/notice`、`/system/notify-template`、
`/system/user-message`。站内信接口之所以打成 `/system/notify-message`，是因为
`UserMessageController` 的元数据 `aliasPaths: ["/system/notify-message"]` 在同一路由下挂了第二份
CRUD + 自定义端点（`/page`、`/get-unread-count`、`/update-read`、`/update-all-read` 等）。

## 装配方式

由后端菜单 `component` 解析到本包页面；宿主只装依赖不写路由表。
「我的站内信」的 `v-meta` 里带 `hidden: true`，所以它可路由、可作为下钻页打开，但不占导航位；
`parentName: '系统管理'` 让它挂进 `/system`（URL 由 `system-user` 的 `system/user/index.vue`
里 `parent: '/system'` 钉住）。

## 验证

```bash
cd ui && npm run typecheck
```

本包没有 `test` 脚本，验证随宿主：`cd ui && npm run typecheck` 本地可跑，生产打包在 182 TeamCity 执行。
