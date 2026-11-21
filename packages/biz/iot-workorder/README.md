# 工单页面包（@zjarlin/iot-workorder-ui，历史资产）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-workorder-ui": "file:../studio/packages/biz/iot-workorder"`，
维修 / 保养 / 巡检 / 抄表四组共 14 个页面与它们的接口就同时到位。

**但这四组功能已经退役，装上也进不去**：

- 后端模块 `studio/lib/biz/iot/iot-workorder` 已于 2026-11-13 整体删除（它只靠编译期生成器
  产出实体，退役生成链后无法编译），本仓没有任何 `/iot/work-order`、`/iot/patrol-*`、
  `/iot-repair-task`、`/iot/maintenance-*` 的 Controller —— 这些地址线上 404；
- 14 个页面的菜单入口也已在菜单层全部停用（见「页面」一节的三字段约定 + 三份迁移）；
- 本应用改为 `runtime_resource` 只读 Avue 资源（基础设施 → 数据管理 `/infra/data`）。

保留这个包是为了：页面文件与 `v-meta` 是「工单能力将来重建」的参考实现，且现有菜单行
需要有人接管，否则同步会把目录判成无人声明。

## 页面

14 条 `v-meta` 都只写 `parentName` + `name`（其中 2 条另带存量 `v-meta:id`，见下）；
`hidden` / `disabled` / `button` 写在包根 `pages.config.json`，`path` 只在需要钉死存量 URL 的详情页写。目录 URL 由宿主
`ui/pages.config.json` 的 `directories` 钉住（`维修管理 → /Repair`、`巡检管理 → /inspection`、
`保养管理 → /Maintenance`、`抄表管理 → /MeterReading`）。

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（页面无 `defineOptions`，按组件路径推导） |
| --- | --- | --- | --- |
| 巡检点 | `frontend/views/Inspection/dot/index.vue` | `/inspection/dot` | `InspectionDot` |
| 巡检路线 | `frontend/views/Inspection/line/index.vue` | `/inspection/line` | `InspectionLine` |
| 巡检计划 | `frontend/views/Inspection/plan/index.vue` | `/inspection/plan` | `InspectionPlan` |
| 巡检任务 | `frontend/views/Inspection/task/index.vue` | `/inspection/task` | `InspectionTask` |
| 巡检任务详情 | `frontend/views/Inspection/task/detail.vue` | `/inspection/task/detail/:id`（包配置） | `InspectionTaskDetail` |
| 保养计划 | `frontend/views/Maintenance/planList/index.vue` | `/Maintenance/planList` | `MaintenancePlanList` |
| 保养任务 | `frontend/views/Maintenance/taskList/index.vue` | `/Maintenance/taskList` | `MaintenanceTaskList` |
| 数据入库（抄表） | `frontend/views/MeterReading/incoming/index.vue` | `/MeterReading/incoming` | `MeterReadingIncoming` |
| 维修指派 | `frontend/views/Repair/assign/index.vue` | `/Repair/assign` | `RepairAssign` |
| 维修指派详情 | `frontend/views/Repair/assign/detail.vue` | `/Repair/assign/detail` | `RepairAssignDetail` |
| 故障上报记录 | `frontend/views/Repair/faultList/index.vue` | `/Repair/faultList` | `RepairFaultList` |
| 故障详情 | `frontend/views/Repair/faultList/detail.vue` | `/Repair/faultList/detail` | `RepairFaultListDetail` |
| 维修任务 | `frontend/views/Repair/repair-task/index.vue` | `/Repair/repair-task` | `RepairTask` |
| 维修任务详情 | `frontend/views/Repair/repair-task/detail.vue` | `/Repair/repair-task/detail` | `RepairTaskDetail` |

- 路径没写就按「文件位置去掉父目录前缀」推导：`Inspection/dot/index` 去掉 `/inspection` 前缀、
  去掉结尾 `index` → `/inspection/dot`。只有 `Inspection/task/detail` 在包内
  `pages.config.json` 里钉了 `path: "/inspection/task/detail/:id"`（存量收藏带 id）。
- 路由名按组件路径 PascalCase 推导（`Repair/repair-task` 相邻段重复词 `repair` 只保留一次 →
  `RepairTask`）。**这 14 个页面文件里都没有 `defineOptions({ name })`**，所以表格第三列是推导值；
  给其中一页加 `defineOptions` 会立刻改掉那一页的路由名，联调前先搜 `router.push({ name })`。
  包内另有 3 处 `defineOptions({ name: 'SystemNoticeForm' })`（`Inspection/line/dot.vue`、
  `Inspection/line/lineForm.vue`、`Repair/assign/assign.vue`），那是列表页里弹窗子组件的组件名，
  不是页面锚点、不进路由表，也不参与上表的推导；三个都写成同一个名字是历史遗留，
  只有当它们被 `<KeepAlive include>` 之类按组件名命中时才有影响，改名不要顺手做。
- 14 条覆盖字段（包根 `pages.config.json`）全是
  `{ "hidden": true, "disabled": true, "button": false }`；只有 `Inspection/task/detail`
  多一个 `path`，其余详情页的 URL 仍按组件路径推导。
- 两处存量 `v-meta:id`（`Repair/faultList/index` → `'Fault-faultList'`、
  `Repair/faultList/detail` → `'Fault-faultList-detail'`）不能替换：后端 `system_menu` 里
  已存这两行，换 id 等于换身份。
- 页面里跳详情用的是字面路径（`/Repair/assign/detail`、`/Repair/faultList/detail`、
  `/Repair/repair-task/detail`）。`Maintenance/taskList` 例外：它 push 的是
  `'/maintenance/tasks/detail'`（`api/task.ts` 的 `taskDetailPath`），而 `taskList/detail.vue`
  **没有 `v-meta`、不在路由表里** —— 这条「查看」在退役前就已经是死链，恢复时要么补锚点
  要么改路径，别照抄。

### 退役三字段：`hidden` + `disabled` + `button: false`，缺一不可

`MeterReading/incoming/index.vue` 顶部的注释是这套写法的解释源，摘录要点：

- `hidden: true` → `visible=false`，侧栏不渲染；
- `disabled: true` → `status=0`，登录接口下发的菜单树里没有它，**直链也不再解析路由**；
  只写 `hidden` 会留下「侧栏看不见、直链还能进」的半退役页面；
- `button: false` → 不再自动采集页面里的 `el-button`，否则下次 `POST /system/menu/metadata/sync`
  会把 11/50 条按钮权限按声明默认值重新声明回来；
- 把整条 `v-meta` 删掉更糟：目录名是事实源，删了目录会被判成无人声明。

声明只是「初始值」，压不住人工覆盖 —— 所以还要靠迁移把停用状态钉进
`system_menu_metadata.overrides`（优先级高于声明默认值）。只删数据库行没有用：
超管下次登录触发同步时会按源码声明重新 upsert 回来。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**/*.{vue,tsx}')）
pages.config.json                     14 个页面的 hidden / disabled / button（+ 巡检详情 path）
frontend/views/{Inspection,Maintenance,MeterReading,Repair}/   四组页面（含各自的表单 / 详情 / 子组件）
frontend/api/iot/work-order/               工单、巡检计划/点/路线/任务、维修任务接口
frontend/api/iot/equipment/                设备、设备分类、设备数据/事件/命令、产品下拉、首页状态
frontend/assets/imgs/monitoring/           抄表/监控用的位图（Group 1142813267.png）
```

- 没有 `public.ts`：不对外提供 SPI，宿主只按菜单 `component` 解析页面。
- 切片内只有一份非页面纯函数：`Inspection/plan/planPayload.mjs`（见下节），**没有测试文件**。
- `Maintenance/taskList/api/task.ts` 自带 `MaintenanceTask` / `MaintenancePlan` 类型与
  `taskListPath` / `taskDetailPath` 两个常量，与 `frontend/api/iot/*` 不重复。

## 边界与门禁

- 本包不导出组件，其他功能包不得 `import '@iot-workorder/...'` 的深层文件（门禁第 5 条）。
- 依赖只声明 `peerDependencies`（`vue`、`vue-router`、`element-plus`、`@ui-kit/system-services`、
  `@zjarlin/ui-kit`），不自带 `node_modules`。
- 宿主别名 `@iot-workorder` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- **恢复工单能力的前提**：先重建后端模块并在 `backend/module.yaml` 声明，再按三份退役迁移的
  注释把 `system_menu_metadata` 改回来、同时去掉 `pages.config.json` 里的
  `hidden` / `disabled` / `button`。只改前端一行都不够。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条现在判两件事（最近一次实测 `EXIT=0`）：A「页面锚点只写名字」—— 14 条 `v-meta`
  都只有 `parentName` + `name`，`hidden` / `disabled` / `button` / `path` 全在包根
  `pages.config.json`；B「共享目录须在宿主目录表登记」—— 本包四组页面挂在 `维修管理` /
  `巡检管理` / `保养管理` / `抄表管理`，每个目录都只由本包供页面，不强制登记，
  而宿主 `directories` 里本来就有这四条。
- 菜单可达性（门禁第 7 条）也要记住：本应用已经在迁移里把这些 component 停用，
  所以「宿主装没装 `@zjarlin/iot-workorder-ui`」不影响这一条通过。

## 接口

后端路径前缀 `/iot`（维修任务例外，是 `/iot-repair-task`）。**全部后端未装配，线上 404**：

| 前端文件 | 接口 |
| --- | --- |
| `api/iot/work-order/index.ts` | `/iot/work-order/{page,get?id,create}` |
| `api/iot/work-order/patrol-plan.ts` | `/iot/patrol-plan/{page,get?id,create,update,delete?id,delete-list}` |
| `api/iot/work-order/patrol-point.ts` | `/iot/patrol-point/{page,get?id,create,update,delete?id,delete-list,list-all}` |
| `api/iot/work-order/patrol-route.ts` | `/iot/patrol-route/{page,simple-list,get?id,create,update,delete?id,delete-list}` |
| `api/iot/work-order/patrol-task.ts` | `/iot/patrol-task/{page,get?id,create,update,delete?id,delete-list,detail}` |
| `api/iot/work-order/repair.ts` | **`/iot-repair-task`**`/{page,get?id,create,update,delete?id,delete-list}`（注意前缀不是 `/iot/repair-task`） |
| `Maintenance/taskList/api/task.ts` | `/iot/maintenance-plan/simple-list`、`/iot/maintenance-task/{create,detail,history-page,view-page,delete,delete-list}` |
| `api/iot/equipment/equipmentx.ts` | `/iot/device/{page,get?id,simple-list,create,update,delete,delete-list,export-excel}`、`/iot/home/statusCount` |
| `api/iot/equipment/device-category.ts` | `/iot/device-category/{list,simple-list,tree,tree-list,get?id,create,update,move,delete,delete-list,export-excel,breadcrumb,getDeviCecategoryList}` |
| `api/iot/equipment/device-data.ts` | `/iot/device-data/getByDeviceId`、`/iot/device-event/getByDeviceId`、`/iot/device-command/{getByDeviceId,sendCommand}` |
| `api/iot/equipment/product-select.ts` | 产品下拉（复用 `/iot/product/page`） |

- 设备与设备分类这两组接口虽然前缀是 `/iot/*`，但它们的提供方是 `iot-device` 等仍然存活的模块；
  退役的只有「工单 / 巡检 / 维修 / 保养」这一支 —— 修页面时先分清是哪一支，不要一律当 404。
- 维修任务前缀是**连写的** `/iot-repair-task`，写成 `/iot/repair-task` 会 404；
  这条在恢复后端时也要跟着对齐（后端模块名与路由前缀要保持同一个事实源）。

## 验证

```bash
# 纯函数：巡检计划的处理人收敛
# 后端 iot_patrol_plan.handler_id 是单个 BIGINT，表单历史上绑成多选角色，
# 提交 ["2"] 会让 Jackson 反序列化 Long 失败 —— buildPlanPayload 统一收敛成单个用户编号，
# 并按用户资料回填姓名/电话；清空处理人时同步清空冗余字段。
cd studio/packages/biz/iot-workorder && node -e "
import('./frontend/views/Inspection/plan/planPayload.mjs').then((m) => {
  const p = m.buildPlanPayload({ handlerId: ['2','3'], handlerName: 'x' }, [{ id: 3, nickname: '张三', mobile: '138' }])
  const ok = p.handlerId === 3 && p.handlerName === '张三' && p.handlerMobile === '138'
    && m.normalizeHandlerId('') === undefined
  console.log(ok ? 'planPayload ok' : 'planPayload FAILED'); process.exit(ok ? 0 : 1)
})"

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

- 本包没有 `*.test.mjs`：唯一的纯函数是 `Inspection/plan/planPayload.mjs`，上面那条 `node -e`
  就是它的验收（实测 `planPayload ok`）。
- 退役口径的浏览器回归是 `ui/scripts/verify-retired-route.mjs`：它用夹具菜单（含
  `Repair/faultList/index` 这条已停用的 component）验证「旧收藏 / 老链接进来不落 404 卡片」，
  证据落 `artifacts/retired-route/*.png`。这条脚本**在 182 上跑**（需要 `ui/dist` 产物，
  本机不构建）。
- 界面验收（恢复功能后才有意义）在 182 流水线部署后做：四组页面能从侧栏进入、列表能查能筛、
  详情能打开、抄表入库能选设备并提交。
