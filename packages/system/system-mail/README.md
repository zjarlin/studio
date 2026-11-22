# 邮件管理页面包

包名 `@zjarlin/system-mail-ui`：邮件账号、邮件模板与邮件发送日志三个页面，模板支持测试发送。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 邮件账号（列表页） | [frontend/views/system/mail/account/index.vue](frontend/views/system/mail/account/index.vue) | `system/mail/account/index` |
| 邮件账号表单 | [MailAccountForm.vue](frontend/views/system/mail/account/MailAccountForm.vue) | 无（列表页弹窗） |
| 邮件账号详情 | [MailAccountDetail.vue](frontend/views/system/mail/account/MailAccountDetail.vue) | 无（列表页弹窗） |
| 邮件模板（列表页） | [frontend/views/system/mail/template/index.vue](frontend/views/system/mail/template/index.vue) | `system/mail/template/index` |
| 模板表单 / 测试发送 | [MailTemplateForm.vue](frontend/views/system/mail/template/MailTemplateForm.vue) / [MailTemplateSendForm.vue](frontend/views/system/mail/template/MailTemplateSendForm.vue) | 无（列表页弹窗） |
| 邮件日志（列表页） | [frontend/views/system/mail/log/index.vue](frontend/views/system/mail/log/index.vue) | `system/mail/log/index` |
| 邮件日志详情 | [MailLogDetail.vue](frontend/views/system/mail/log/MailLogDetail.vue) | 无（列表页弹窗） |

- 三个列表页都是 `Search` + `Table`（`@zjarlin/ui-kit` 的 schema 驱动表格），
  列、搜索项、详情字段都写在各自的 `allSchemas`（`CrudSchema`）里，不在模板里手写列。
- 发送日志是只读的：没有新增/编辑，只有查询与详情。
- 模板的「测试发送」是独立弹窗组件，选收件人后调用模板的 `send-mail`，不落库。

## 入口与依赖

[pages.ts](pages.ts)：`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')`。
`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@ui-kit/system-services`、`@zjarlin/ui-kit`
（`@ui-kit/types/crud` 的 `CrudSchema`、`@ui-kit/utils/format-time`）。

接口子路径：`@ui-kit/system-services/system/mail/account`（`/system/mail-account/*`）、
`.../system/mail/template`（`/system/mail-template/*`）、`.../system/mail/log`（`/system/mail-log/*`）。
后端 `studio/lib/system/mail` 的三个 `routeKey` 与之一一对应。

## 装配方式

由后端菜单 `component`（`system/mail/{account,template,log}/index`）解析到本包页面；
宿主只安装依赖、不写第二份路由表。表单与详情组件都从列表页 `import`，不进 `pages` 锚点。

## 验证

```bash
cd ui && npm run typecheck
```

本包没有 `test` 脚本，验证随宿主：`cd ui && npm run typecheck` 本地可跑，生产打包在 182 TeamCity 执行。
