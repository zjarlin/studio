# 短信管理页面包

包名 `@zjarlin/system-sms-ui`：短信渠道、短信模板与短信发送日志三个页面，模板支持测试发送。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 短信渠道（列表页） | [frontend/views/system/sms/channel/index.vue](frontend/views/system/sms/channel/index.vue) | `system/sms/channel/index` |
| 短信渠道表单 | [SmsChannelForm.vue](frontend/views/system/sms/channel/SmsChannelForm.vue) | 无（列表页弹窗） |
| 短信模板（列表页） | [frontend/views/system/sms/template/index.vue](frontend/views/system/sms/template/index.vue) | `system/sms/template/index` |
| 模板表单 / 测试发送 | [SmsTemplateForm.vue](frontend/views/system/sms/template/SmsTemplateForm.vue) / [SmsTemplateSendForm.vue](frontend/views/system/sms/template/SmsTemplateSendForm.vue) | 无（列表页弹窗） |
| 短信日志（列表页） | [frontend/views/system/sms/log/index.vue](frontend/views/system/sms/log/index.vue) | `system/sms/log/index` |
| 短信日志详情 | [SmsLogDetail.vue](frontend/views/system/sms/log/SmsLogDetail.vue) | 无（列表页弹窗） |

- 模板与日志两页都要按渠道筛选，因此都额外引用 `smsChannel` 接口取渠道下拉
  （模板页 3 处、日志页 2 处引用），渠道页本身只用自己的接口。
- 日志页展示发送状态、接收状态、API 请求/回执编号；数据只读。
- 与邮件不同，短信页用的是 Element Plus 原生 `el-form` + `el-table` 写法，没有 `CrudSchema`。
- 渠道有回调入口：后端 `SmsCallbackController` 挂在 `/system/sms/callback`，前端不提供页面。

## 入口与依赖

[pages.ts](pages.ts)：`export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')`。
`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@ui-kit/system-services`、`@zjarlin/ui-kit`
（`@ui-kit/host`、`@zjarlin/ui-foundation/{enum/constants,file/download,time/format-time}`）。

接口子路径：`@ui-kit/system-services/system/sms/sms-channel`（`/system/sms-channel/*`）、
`.../system/sms/smsTemplate`（`/system/sms-template/*`）、`.../system/sms/smsLog`（`/system/sms-log/*`）。
后端 `studio/lib/system/sms` 的 `routeKey` 与之对应，另有 `/system/sms/callback` 只服务渠道回调。

## 装配方式

由后端菜单 `component`（`system/sms/{channel,template,log}/index`）解析到本包页面；
宿主只安装依赖、不写第二份路由表。表单、详情、测试发送都是列表页私有弹窗。

## 验证

```bash
cd ui && bun run typecheck
```

本包没有 `test` 脚本，验证随宿主：`cd ui && bun run typecheck` 本地可跑，生产打包在 182 TeamCity 执行。
