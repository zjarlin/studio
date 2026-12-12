# 系统管理旧页面源码归档

2026-12-11 从 Studio 提交 `f6289fc2647dc9de99c46cb95ac240e455d43100` 取出以下 8 个页面。9 个配套组件和 3 个包的 `pages.ts` 一并保留，共 20 个文件。[源码目录](./source/packages/system/) 按原路径组织，可以直接打开单个 Vue 文件。

| 原功能包 | 页面入口 | 随页保留的组件 |
| --- | --- | --- |
| `system-message` | [公告](./source/packages/system/system-message/frontend/views/system/notice/index.vue)、[站内信模板](./source/packages/system/system-message/frontend/views/system/notify/template/index.vue)、[站内信消息](./source/packages/system/system-message/frontend/views/system/notify/message/index.vue)、[我的站内信](./source/packages/system/system-message/frontend/views/system/notify/my/index.vue) | 公告和模板表单、模板测试发送、两种消息详情 |
| `system-sms` | [短信渠道](./source/packages/system/system-sms/frontend/views/system/sms/channel/index.vue)、[短信模板](./source/packages/system/system-sms/frontend/views/system/sms/template/index.vue)、[短信日志](./source/packages/system/system-sms/frontend/views/system/sms/log/index.vue) | 渠道和模板表单、模板测试发送、日志详情 |
| `system-llm` | [模型服务商与提示词配置](./source/packages/system/system-llm/frontend/views/system/llm/config/index.vue) | 编辑交互在页面内 |

归档时，宿主 `ui/package.json` 未直接依赖这三个包，页面目录只从已安装的前端包加载。消息与短信的后端服务和共享契约仍在各自功能包中。LLM 包保留共享契约与 HTTP 客户端，配置页依赖的 `/system/llm-config*` 端点尚未迁入 TS 后端。

## 按包取回源码

在 Studio 根目录执行。以下示例将短信页面、弹窗和旧入口提取到一个新建的临时目录，另外两个包可替换 `package` 的值。

```bash
package=system-sms
destination=$(mktemp -d)
cp -R "docs/finished/system-handwritten-pages/source/packages/system/$package/." "$destination/"
ls "$destination"
```

若要重新接入宿主，将选定页面及其组件放回该包的 `frontend/views/`，按现行表单门禁适配，在 `ui/package.json` 加入该包的直接依赖，并在 `ui/src/host/registrations.ts` 导入其 `/di`。页面目录按约定自动发现。旧版包出口和发布文件清单可在 Studio 根目录用 `git show "f6289fc26:packages/system/$package/package.json"` 查看。

## 核对原文

在 Studio 根目录执行。命令从历史提交取出三个包当时的完整前端目录及页面入口，与归档逐个比对。全部相同时 `diff` 退出码为 0。

```bash
set -o pipefail
original=$(mktemp -d)
git archive f6289fc26 packages/system/system-{message,sms,llm}/{frontend,pages.ts} |
  tar -x -C "$original" &&
  diff -r "$original" docs/finished/system-handwritten-pages/source
```

## 宿主通知探针

宿主旧探针验证「我的站内信」作为 SCADA 图元时的行为。其源码和编译快照可从宿主提交 `e0bf5d236cb84398b4e8a9add9e35f79fab9cc87` 一起取回。在宿主仓库根目录执行以下命令，文件会写入新的临时目录。

```bash
destination=$(mktemp -d)
git archive e0bf5d236 ui/scripts/page-symbol-assets/{NotifyProbe.vue,notify-main.ts,notify.html,verify-notify.mjs,notify-artifacts.json} |
  tar -x -C "$destination"
```
