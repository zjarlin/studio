# 告警中心功能包（@zjarlin/iot-alert-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-alert-ui": "file:../studio/packages/biz/iot-alert"`（当前宿主就是 `file:`，
不是 `link:`），规则引擎 / 告警配置 / 记录 / 接收人 / 通知策略 / 通知组六个页面、告警中心
流程壳与实时提醒通道就同时到位，不需要再引用包内任何深层文件。

> 2026-12-07：原 `@zjarlin/iot-rule-ui` 整体并入本包。规则产生告警、告警链路的派发器
> 又被规则运行时复用，两个半边本来就是一条链路；分仓的代价是「装一个依赖」要装两个，
> 而且告警中心的四步流程壳横跨两个包，只能落在宿主 `ui/src/`。并入后页面 `component`
> 与 URL 一字未变（文件仍在 `frontend/views/iot/rule/engine/`），菜单元数据由同步流程按
> `component` 认领旧行，不需要数据迁移；流程壳也搬回本包，由四个步骤页在模板根部自注册。

> 三层分层口径（2026-11-19 起）：**检测规则**只判断异常并留痕，**通知策略**是收件人 / 渠道 /
> 模板 / 重复间隔 / 静默 / 抑制的唯一事实来源，**自动化**负责受约束执行。
> 规则编辑页的「执行动作」只提供两种内置选项、可同时勾选：**WebSocket 弹窗通知**
> （`SHOW_POPUP`，命中时直接向本租户在线用户推弹窗，不写告警库）与**入告警库**
> （`CREATE_ALARM`，写告警记录后交给通知策略按收件人 / 渠道派发）。
> 两种动作的文案都支持 `${变量}` 模板，或切到 Monaco 里写 TypeScript 回调
> （`params.messageMode = SCRIPT`）；脚本在规则进程内执行，失败回退模板。
> 历史的「设备动作 / 发送通知」不在编辑器新增，存量规则原样保留、可删除。
> 「创建工单」自 2026-12-12 起整体退役（待办工单页面 / Controller / Store 已删除）：
> 动作类型仍留在目录里让存量已发布规则能编译，运行期只回执 `SKIPPED`。

## 页面

页面锚点都带 `v-meta`，由后端菜单 `component`（`iot/alert/config/index` 这类路径）装载，
宿主不写第二份路由表。

| 页面 | 组件路径（相对包根） | 路径（`v-meta` 显式绝对 path） | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- |
| 告警配置（历史兼容） | `frontend/views/iot/alert/config/index.vue` | `/iot/alert/config` | `IotAlertConfig` |
| 告警记录 | `frontend/views/iot/alert/record/index.vue` | `/iot/alert/record` | `IotAlertRecord` |
| 告警接收人 | `frontend/views/iot/alert/recipient/index.vue` | `/iot/alert/recipient` | `IotAlertRecipient` |
| 通知策略 | `frontend/views/iot/alert/notify-policy/index.vue` | `/iot/alert/notify-policy` | `NotifyPolicyPage` |
| 通知组 | `frontend/views/iot/alert/notify-group/index.vue` | `/iot/alert/notify-group` | `NotifyGroupPage` |
| 场景联动（规则引擎） | `frontend/views/iot/rule/engine/index.vue` | `/iot/rule/engine` | `IoTGeneralRuleEngine` |

四个步骤页（场景联动 / 通知组 / 通知策略 / 告警记录）的模板根是
`<AlertWorkflow v-meta="…">`：流程壳只提供步骤条与上/下一步，页面身份（`parentName` / `name`）
仍由各页自己的 `v-meta` 声明，宿主 router 不认识「告警中心」这条流程。步骤之间的真实 URL
由流程壳按 `route.meta.pageComponent` 现查，菜单行缺失或被隐藏时该步自动消失（第 2、3 步标「可选」；
当前页正好是隐藏步骤时只渲染页面内容，不显示步骤条）。

六条 `v-meta` 的目录归属：告警配置 / 告警接收人写 `parentName: '告警管理'`（迁移已把它们
置为不可见）；四个流程页写 `parentName: '告警中心'`。告警记录页额外用
`parent: '/iot/alert-center'` 把目录 URL 钉成种子行 5028 的地址，采集器再按 URL 前缀 `/iot`
把该目录挂到「物联网」下；其余三页只写 `parentName` 挂进同一目录。四个流程页各自写绝对
`path`，侧栏层级由 `parentName` 决定、前端路由由 `path` 决定，两者互不拼接。
旧名 `group` 也接受；`component` 不带包名。

告警记录页的「轨迹」按钮打开详情弹窗，展示生命周期状态、状态转换事件
（PENDING / FIRING / ACKNOWLEDGED / RECOVERING / RECOVERED）与投递回执
（渠道 / 收件人 / 状态 / 次数 / 错误），并可直接确认或人工恢复。
事件由 `AlarmLifecycleService` 写入 `iot_alarm_lifecycle_event`；回执按告警 id 关联
（`IotAlarmBroadcaster` 把告警 id 作为 `iot_notify_delivery.event_id`）。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**')）
frontend/alert-center/                告警中心流程壳（无页面身份，不进 views/；四个步骤页在模板根部包一层）
frontend/views/iot/alert/api/               告警配置、记录、推送人、通知策略、通知组、场景规则接口
frontend/views/iot/alert/alarm/            实时通道（socket 纯函数 + composable + 宿主挂载点）
frontend/views/iot/alert/{config,record,recipient,notify-policy,notify-group}/   五个页面（含各自的表单/接收方式子组件）
frontend/views/iot/rule/engine/            规则引擎页（列表 + 表单 + 条件/动作/模拟面板 + 默认值纯函数）
backend/service/rule-*.ts                  规则目录、编译、求值、调度、事件派发与运行时装配
backend/rule-sql.ts                        规则域的方言适配（与告警侧 `sql.ts` 各持一份）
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
- 规则引擎页的明细（`RuleEngineForm` 取数/保存/校验/模拟、`RulePredicateEditor` 的嵌套
  AND/OR/NOT、集合聚合与周期对比的边界）见
  [engine/README.md](frontend/views/iot/rule/engine/README.md)。
  `engine/rule-defaults.mjs` + `.d.mts` 是无副作用纯函数
  （`defaultRule()` / `defaultAction(id, action?)` / `defaultParamsFor(action)` /
  `defaultMessageScript()` / `defaultSimulationRange()`）。
- 级别与渠道字典双方言同口径（`V20261119_130000__iot_alert_dictionary_alignment.sql`）：
  `iot_alert_level` = 1 提示 INFO / 3 警告 WARN / 5 错误 ERROR；
  `iot_alert_receive_type` = 1 短信 / 2 邮件 / 3 站内信 / 4 WebSocket 弹窗。
  前端不要硬编码其它 value，优先复用 `notify-policy.ts` 的 `NOTIFY_CHANNELS` / `ALERT_LEVELS`。

## 边界与门禁

- 实时提醒的挂载点是 `frontend/layout-plugin.ts`（`Layout` 插件按清单子路径
  `./layout-plugin` 装载），它引 `alarm/AlarmNotificationHost.vue`（无可见 DOM）。
  **没装这个包就没有实时通知**（也不会报错）：六个页面照常工作，只是不弹提醒。
  `AlarmNotificationHost` 自己读 `appConfig.apiBase`，包内不读路由、不判断展示态。
- 切片没有 `public.ts`：跨切片/宿主一律走包名导出（`@zjarlin/iot-alert-ui/...`），
  不再有「谁都可以往公开入口塞一个导出」的第二条通道。
- 切片内部文件不外泄：跨切片/宿主直连 `config/**`、`record/**`、`recipient/**`、`api/**` 属违规。
- 规则引擎的 14 条端点全部由本包实现（`backend/controller/rule-engine-controller.ts`），
  已退役的数据桥接不再注册占位路由；规则生命周期
  `DRAFT → VALIDATED → PUBLISHED`（`DISABLED` / `ARCHIVED` 为旁支），
  `update` / `publish` 带 `expectedVersion` 做乐观锁。
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`
  （第 1/2 条包清单契约、第 3 条依赖声明、第 4 条平行目录、第 5 条跨切片直连、第 6 条悬空引用，
  非 0 即断构建）。旧文档里的 `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，
  不要再照着那条命令找脚本。
- 宿主侧别名 `@iot-alert` 指向本包 `frontend`（`ui/vite.config.ts` 与 `ui/tsconfig.json`），
  必须排在 `@iot` 之前：字符串前缀相同时短的那条会把 `@iot-alert/...` 吃掉。
- 包清单只声明 `peerDependencies`（`vue`、`element-plus`、`@zjarlin/ui-kit`），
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
| `shared/rule-api.ts` | `/iot/general-rule-engine/{catalog,page,get,create,update,validate,simulate,publish,enable,disable,delete,versions,executions}`（规则引擎，手写 Controller） |

实时帧的主题与事件名是 `iot.fault-alarm`、`iot.fault-alarm.subscribe` 与
`iot.fault-alarm.created / updated / recovered`，与后端 `IotAlarmEvent` 对齐；
订阅帧是 `{"type","content"}` 的字符串包裹格式，`content` 里再放 `{"subscribed":true}`。

## 182 隔离验收

2026-12-11 在 `okm182` 用 504 条 PostgreSQL 迁移、BifroMQ、宿主、Vite 与 Chromium
重放真实 MQTT 消息。浏览器经正式 HTTP 创建私有设备装配并发布 EVENT 规则，先收到
独立主题的就绪事件，然后业务主题只发布一次；设备事件、规则执行、告警查询与页面可见行
都落在同一条消息上。完整命令与失败修复见宿主迁移台账，机器可读结果为
[checks.json](docs/evidence/mqtt-to-alert-182.json)，页面行为证据为
[alarm-row.png](docs/evidence/mqtt-to-alert-182.png)。

## 验证

```bash
# 单元测试（告警纯函数 + 规则编译/求值/事务边界）
cd studio/packages/biz/iot-alert && bun test tests

# 规则默认值纯函数
cd studio/packages/biz/iot-alert && node -e "
import('./frontend/views/iot/rule/engine/rule-defaults.mjs').then((m) => {
  const r = m.defaultRule()
  const ok = r.ruleCode === '' && r.when.type === 'CONDITION' && r.then.length === 1 && r.then[0].action === 'CREATE_ALARM'
  console.log(ok ? 'rule-defaults ok' : 'rule-defaults FAILED'); process.exit(ok ? 0 : 1)
})"


# 类型（宿主侧，含页面包）
cd ui && bun run typecheck

# 功能包门禁（仓库根）
node studio/scripts/feature-package-check/cli.mjs
```

界面验收在 182 流水线部署后做（本地可跑静态门禁与轻量检查）：
告警配置能增删改查（历史兼容）、告警记录能按级别/处理状态筛选并能「处理」一条、
接收人能维护手机号/邮箱、通知策略能配置级别→渠道组合并预览投递与创建静默、
超管登录后右上角能收到实时通知；规则能建草稿、校验、模拟、发布启用。
