# 规则功能包（@zjarlin/iot-rule-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-rule-ui": "file:../studio/packages/biz/iot-rule"`（当前宿主就是 `file:`，
不是 `link:`），规则引擎页与数据桥接页（含各自的表单、配置子表单与规则默认值纯函数）
一起可用，不需要再引用包内任何深层文件。

## 页面

| 页面 | 组件路径（相对包根） | 路径（不写 `path` 时按文件位置推导） | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- |
| 规则引擎 | `frontend/views/iot/rule/engine/index.vue` | `/iot/rule/engine` | `IoTGeneralRuleEngine` |
| 数据桥接 | `frontend/views/iot/rule/databridge/index.vue` | `/iot/rule/databridge` | `IotDataBridge` |

两条 `v-meta` 都只写 `parentName: '物联网'`（旧名 `group`）+ `name`：目录 URL 取宿主
`ui/pages.config.json` 的 `directories`（`物联网 → /iot`），页面段按文件位置推导，
`path` / `hidden` 这类功能字段若要覆盖就写包根 `pages.config.json` 的 `pages`
（本包目前没有需要覆盖的字段）。页面由后端菜单 `component`
（`iot/rule/engine/index`、`iot/rule/databridge/index`）解析。

数据桥接菜单在本应用（water-treatment）已由
`backend/src/main/resources/db/migration/V20261112_160000__retire_examples_and_data_flow_menus.sql`
停用：**只停菜单入口，不删页面、不删包、不动 `/iot/data-bridge` 接口**——
页面仍在包里，iot-platform 这类宿主照旧可用，`/iot/rule/databridge` 直链会走「入口已下线」兜底。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**')）
frontend/views/iot/rule/public.ts          公开入口：默认值工厂 + 两个 Api
frontend/views/iot/rule/engine/            规则引擎（列表 + 表单 + 条件/动作/模拟面板 + api.ts）
frontend/views/iot/rule/databridge/        数据桥接（列表 + 表单 + 各 MQ/HTTP 配置子表单 + api.ts）
```

- `engine/` 明细（`RuleEngineForm` 取数/保存/校验/模拟、`RulePredicateEditor` 的嵌套
  AND/OR/NOT、集合聚合与周期对比的边界）见 [engine/README.md](frontend/views/iot/rule/engine/README.md)。
- `engine/rule-defaults.mjs` + `.d.mts`：`defaultRule()` / `defaultAction(id)` /
  `defaultSimulationRange()` 三个纯函数，没有测试文件也没有副作用，可直接 `node -e` 导入验证。
- `databridge/config/` 按协议一类一个表单：`HttpConfigForm`、`MqttConfigForm`、
  `RocketMQConfigForm`、`KafkaMQConfigForm`、`RabbitMQConfigForm`、`RedisStreamMQConfigForm`，
  由 `config/index.ts` 统一再导出；它们与 `IoTDataBridgeForm.vue` 都是切片私有。

## 边界与门禁

- 对外只认 `frontend/views/iot/rule/public.ts`：`defaultRule` / `defaultAction` /
  `defaultSimulationRange`、`RuleEngineApi`、`DataBridgeApi`，再无别的导出。
- 其他功能或宿主不得直连 `engine/**`、`databridge/**` 内部文件（含 `api.ts` 之外的子表单与
  `config/`）；需要新能力先加进 `public.ts`。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`
  （包清单契约、半成品包、依赖声明、平行目录、跨切片直连、悬空引用；非 0 即断构建）。
  旧文档里的 `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照抄。
- 宿主别名 `@iot-rule`（`ui/vite.config.ts`、`ui/tsconfig.json`）必须排在 `@iot` 之前。
- 包清单只声明 `peerDependencies`（`vue`、`element-plus`、`@zjarlin/ui-kit`），不自带 `node_modules`。

## 接口

后端路径前缀 `/iot`；规则引擎实现在
`studio/lib/biz/iot/iot-rule/src/main/kotlin/site/addzero/biz/iot/rule/engine/RuleEngineController.kt`
（`routeKey = /iot/general-rule-engine`），未装配该模块的宿主其接口会 404。

| 前端文件 | 接口 |
| --- | --- |
| `engine/api.ts` | `/iot/general-rule-engine/{catalog,page,get,create,update,validate,simulate,publish,enable,disable,delete,versions,executions}` |
| `databridge/api.ts` | `/iot/data-bridge/{page,get,create,update,delete,export-excel}`；后端实现不在本仓 `backend/module.yaml` 的依赖里，本应用该页已停用菜单 |

- 规则生命周期：`DRAFT → VALIDATED → PUBLISHED`，`DISABLED` / `ARCHIVED` 为旁支；
  `update` / `publish` 带 `expectedVersion` 做乐观锁，版本不一致由后端拒绝。
- `create`/`update` 的 body 只有 `{ dsl }`（`update` 另带 `expectedVersion`），表单结构与
  DSL 一一对应，不额外拼后端字段。

## 验证

```bash
# 纯函数：默认规则是「设备范围 + CONDITION + 一个 CREATE_ALARM 动作」；弹窗/通知动作已弃用
cd studio/packages/biz/iot-rule && node -e "
import('./frontend/views/iot/rule/engine/rule-defaults.mjs').then((m) => {
  const r = m.defaultRule()
  const ok = r.ruleCode === '' && r.when.type === 'CONDITION' && r.then.length === 1 && r.then[0].action === 'CREATE_ALARM'
  console.log(ok ? 'rule-defaults ok' : 'rule-defaults FAILED'); process.exit(ok ? 0 : 1)
})"

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）
node studio/scripts/feature-package-check/cli.mjs
```

本包没有 `*.test.mjs`：唯一的纯函数是 `rule-defaults.mjs`，上面那条 `node -e` 就是它的验收；
`engine/README.md` 里写的 `node --test scripts/rule-engine-form.test.mjs` 在 `ui/scripts/` 下
**不存在**，不要照着跑。界面验收在 182 流水线部署后做（本机只编辑与轻量检查，不构建、不安装）：
规则能建草稿、校验、模拟、发布启用，数据桥接（若宿主放开菜单）能按协议选表单并保存。
