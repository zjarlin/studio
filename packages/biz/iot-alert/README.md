# 告警功能包（@zjarlin/iot-alert-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-alert-ui": "file:../studio/packages/biz/iot-alert"`（当前宿主就是 `file:`，
不是 `link:`），告警配置 / 记录 / 接收人 / 通知策略 / 通知组五个页面与实时提醒通道就同时到位，
不需要再引用包内任何深层文件。

> 三层分层口径（2026-11-19 起）：**检测规则**只判断异常并留痕，**通知策略**是收件人 / 渠道 /
> 模板 / 重复间隔 / 静默 / 抑制的唯一事实来源，**自动化**负责受约束执行。
> 告警配置页与规则里的「弹窗提醒 / 发送通知」是历史兼容入口，不再产生投递；
> 收件人 / 渠道 / 模板请统一在通知策略配置。详见 `docs/iot-alert-notify-redesign-backlog.md`。

## 页面

五个页面锚点都带 `v-meta`，由后端菜单 `component`（`iot/alert/config/index` 这类路径）装载，
宿主不写第二份路由表。

| 页面 | 组件路径（相对包根） | 路径（不写 `path` 时按文件位置推导） | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- |
| 告警配置（历史兼容） | `frontend/views/iot/alert/config/index.vue` | `/iot/alert/config` | `IotAlertConfig` |
| 告警记录 | `frontend/views/iot/alert/record/index.vue` | `/iot/alert/record` | `IotAlertRecord` |
| 告警接收人 | `frontend/views/iot/alert/recipient/index.vue` | `/iot/alert/recipient` | `IotAlertRecipient` |
| 通知策略 | `frontend/views/iot/alert/notify-policy/index.vue` | `/iot/alert/notify-policy` | `NotifyPolicyPage` |
| 通知组 | `frontend/views/iot/alert/notify-group/index.vue` | `/iot/alert/notify-group` | `NotifyGroupPage` |

五条 `v-meta` 都只写 `parentName: '物联网'`（旧名 `group`）+ `name`，没有 `parent` / `path` / `hidden`
这类页面字段（要覆盖就写包根 `pages.config.json` 的 `pages`）。目录 URL 由宿主
`ui/pages.config.json` 的 `directories`（`物联网 → /iot`）提供，页面段按文件位置推导；
`component` 不带包名。

告警记录页的「轨迹」按钮打开详情弹窗，展示生命周期状态、状态转换事件
（PENDING / FIRING / ACKNOWLEDGED / RECOVERING / RECOVERED）与投递回执
（渠道 / 收件人 / 状态 / 次数 / 错误），并可直接确认或人工恢复。
事件由 `AlarmLifecycleService` 写入 `iot_alarm_lifecycle_event`；回执按告警 id 关联
（`IotAlarmBroadcaster` 把告警 id 作为 `iot_notify_delivery.event_id`）。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**')）
frontend/views/iot/alert/public.ts          公开入口：实时提醒挂载点 + socket composable
frontend/views/iot/alert/api/               告警配置、记录、推送人、通知策略、通知组、场景规则接口
frontend/views/iot/alert/alarm/            实时通道（socket 纯函数 + composable + 宿主挂载点）
frontend/views/iot/alert/{config,record,recipient,notify-policy,notify-group}/   五个页面（含各自的表单/接收方式子组件）
```

- `api/*.ts` 按后端资源拆一份：`alert-config.ts`（`AlertConfigApi`，历史兼容）、`alert-record.ts`
  （`FaultAlarmApi`）、`push-recipient.ts`（`PushRecipientApi`）、`notify-policy.ts`（`NotifyPolicyApi`，
  通知策略 / 投递预览 / 重试 / 静默，`NOTIFY_CHANNELS` 与 `ALERT_LEVELS` 是渠道与级别的前端常量）、
  `rule-engine.ts`（`RuleOptionApi`）、`notify-group.ts`（`NotifyGroupApi`，
  通知组与成员维护，策略只引用组 id，不重复配人）。
  `scene-rule.ts` 不再用于新增关联：菜单里的「场景联动」即规则引擎页，
  关联规则下拉、保存与回显统一取 `/iot/general-rule-engine/page`；不在首屏列表里的编号再按
  id 调 `/iot/general-rule-engine/get` 解析名称，仍查不到才回退旧表 `/iot/scene-rule/simple-list`。
  规则编号是雪花 id，保存时必须保持字符串，不能用 `Number()` 转换（会丢精度）。
- `alarm/alarmSocket.mjs` + `.d.mts` 是纯函数（地址拼接、帧解析、级别文案），
  `alarm/useAlarmSocket.ts` 负责连接/重试/心跳，`alarm/AlarmNotificationHost.vue` 是无可见 DOM 的挂载点。
- 子组件保持切片私有：`config/AlertConfigForm.vue`、`config/AlertReceiveTypes.vue`、
  `recipient/RecipientForm.vue` 不出现在任何公开导出里。
- 状态值只认 `common_status` 字典口径：`1=开启/启用`、`0=关闭/停用`；列表 `dict-tag`、查询条件与表单 radio 必须同值同义，不要按 `0=启用` 硬编码。
- 级别与渠道字典双方言同口径（`V20261119_130000__iot_alert_dictionary_alignment.sql`）：
  `iot_alert_level` = 1 提示 INFO / 3 警告 WARN / 5 错误 ERROR；
  `iot_alert_receive_type` = 1 短信 / 2 邮件 / 3 站内信 / 4 WebSocket 弹窗。
  前端不要硬编码其它 value，优先复用 `notify-policy.ts` 的 `NOTIFY_CHANNELS` / `ALERT_LEVELS`。

## 边界与门禁

- 对外只认 `frontend/views/iot/alert/public.ts`：目前导出
  `AlarmNotificationHost`（宿主 `Layout` 挂一次，无可见 DOM）与 `useAlarmSocket`。
  **没挂就没有实时通知**（也不会报错）：五个页面照常工作，只是不弹提醒。
  `AlarmNotificationHost` 自己读 `appConfig.apiBase`，包内不读路由、不判断展示态。
- 切片内部文件不外泄：跨切片/宿主直连 `config/**`、`record/**`、`recipient/**`、`api/**` 属违规。
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`
  （第 1/2 条包清单契约、第 3 条依赖声明、第 4 条平行目录、第 5 条跨切片直连、第 6 条悬空引用，
  非 0 即断构建）。旧文档里的 `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，
  不要再照着那条命令找脚本。
- 宿主侧别名 `@iot-alert` 指向本包 `frontend`（`ui/vite.config.ts` 与 `ui/tsconfig.json`），
  必须排在 `@iot` 之前：字符串前缀相同时短的那条会把 `@iot-alert/...` 吃掉。
- 包清单只声明 `peerDependencies`（`vue`、`element-plus`、`@zjarlin/system-api`、`@zjarlin/ui-kit`），
  不自带 `node_modules`；宿主没装的依赖在包内也用不了。

## 接口

后端路径前缀 `/iot`，实现分别在 `studio/lib/biz/iot/iot-alarm`
（生成的 CRUD Controller，`routeKey` 与下表一致）与 `studio/lib/biz/iot/impl-iot-alert-ktor`
（WebSocket）。

| 前端文件 | 接口 |
| --- | --- |
| `api/alert-config.ts` | `/iot/alert-config/{page,get,simple-list,create,update,delete,delete-list}` |
| `api/alert-record.ts` | `GET /iot/fault-alarm/page`、`POST /iot/fault-alarm/process`；详情弹窗另走 `GET /iot/alarm-lifecycle/detail`、`POST /iot/alarm-lifecycle/{acknowledge,recover}`（手写 Controller） |
| `api/push-recipient.ts` | `/iot/push-recipient/{page,get,simple-list,create,update,delete,delete-list}` |
| `api/notify-policy.ts` | `/iot/notify-policy/{list,save,delete,resolve,dispatch,retry,silences,silence}`（策略 CRUD、投递预览/重投、静默管理，手写 Controller） |
| `api/notify-group.ts` | `/iot/notify-policy/group/{list,save,delete}` + `/iot/notify-policy/group/member/{list→members,save,delete}`（通知组与成员维护，手写 Controller） |
| `api/rule-engine.ts` | `GET /iot/general-rule-engine/page`（告警配置关联规则选项） |
| `api/scene-rule.ts` | `/iot/scene-rule/{page,get,simple-list,create,update,delete,delete-list}`（仅历史关联名称回显用 simple-list） |
| `alarm/alarmSocket.mjs` | `GET {apiBase}/iot/alarm-ws?token=<accessToken>`（`ws:`/`wss:` 按页面协议切换） |

实时帧的主题与事件名是 `iot.fault-alarm`、`iot.fault-alarm.subscribe` 与
`iot.fault-alarm.created / updated / recovered`，与后端 `IotAlarmEvent` 对齐；
订阅帧是 `{"type","content"}` 的字符串包裹格式，`content` 里再放 `{"subscribed":true}`。

## 验证

```bash
# 纯函数单测（9 个用例：地址拼接、订阅帧、帧解析、级别文案）
cd studio/packages/biz/iot-alert && node --test frontend/views/iot/alert/alarm/alarmSocket.test.mjs

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）
node studio/scripts/feature-package-check/cli.mjs
```

界面验收在 182 流水线部署后做（本机只编辑与轻量检查，不构建、不安装）：
告警配置能增删改查（历史兼容）、告警记录能按级别/处理状态筛选并能「处理」一条、
接收人能维护手机号/邮箱、通知策略能配置级别→渠道组合并预览投递与创建静默、
超管登录后右上角能收到实时通知。
