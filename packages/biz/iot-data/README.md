# 遥测数据功能包（@zjarlin/iot-data-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-data-ui": "file:../studio/packages/biz/iot-data"`，
「设备遥测数据」单表查询页与它的只读详情弹窗就同时到位，不需要再引用包内任何深层文件。

## 为什么独立成包

改造前它和「产品与设备」同在 `studio/packages/biz/iot`。两者**没有任何共享代码**：
产品与设备走 `product` / `device` / `product-category` / `device-category` 四组读写接口与
装配页签 SPI，遥测数据只打 `/iot/device-data` 的三个读接口，一行代码都不互相 import。
放在同一个包里，「只想用产品与设备」的宿主被迫多带一张遥测查询页，「只读遥测」也没法单独装。
独立后 `biz/iot` 只剩一个功能，「装不装遥测」是一个明确的决定。

## 页面

| 页面 | 组件路径（相对 `frontend/views`） | 菜单 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 设备遥测数据 | `IotDeviceData/index` | 无（后端 `menu.enabled: false`） | `IotDeviceData` |

- 页面锚点：**没有 `v-meta`**。后端低代码契约里该模型的 `menu.enabled` 是 `false`，
  菜单目录里找不到这个 component，页面只能按 component 直连。**不要顺手补 `v-meta`**：
  page-catalog 会把 `v-meta` 采进菜单声明，等于凭空多出一条侧栏菜单。
- 因此本包也**没有 `pages.config.json`**：没有锚点就没有可覆盖的 `path` / `hidden` 等字段。
- 组件路径保持生成器固化时的身份 `IotDeviceData/index`，与 `@zjarlin/iot-ui` 时期的
  `component` 逐字一致；`pages.ts` 用 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')`
  收集，宿主不写第二份路由表。

## 目录结构

```
pages.ts                              页面入口（glob 收集，见上）
frontend/views/IotDeviceData/
  index.vue                           单表列表（设备编号查询 + 分页 + 「查看」）
  IotDeviceDataApi.ts                 /iot/device-data/*（页面只接 page / get / list-by-condition）
  IotDeviceDataDetail.vue             只读详情弹窗（无编辑按钮）
  README.md                           生成器固化说明
```

- 三个文件都是「Studio 生成后固化为源码」，生成链已退役，人工维护。
- 没有 `public.ts`：单页切片，外部只看页面锚点，不导出任何 API 或组件。
- 详情弹窗只在页面内部用相对路径引入，不经别名。

## 依赖

只声明 `peerDependencies`，不自带 `node_modules`：

| 依赖 | 理由 |
| --- | --- |
| `vue` `^3.5.0` | 框架 |
| `element-plus` `^2.9.0` | `el-form` / `el-table` / `el-descriptions` / `el-button` |
| `@zjarlin/ui-kit` `workspace:*` | `@ui-kit/http`（请求）、`@ui-kit/utils/format-time`（`dateFormatter` / `formatDate`） |

`ref` / `reactive` / `onMounted` 与 `ContentWrap` / `Pagination` / `Dialog` / `Icon` 来自宿主的
AutoImport 与全局组件注册，不是本包的裸依赖，所以不进清单（与 `biz/iot` 的处理一致）。

不声明 `echarts` / `ag-grid` / `@zjarlin/iot-assembly-ui` / `@zjarlin/system-api`：本包一个都不用。

## 接口

后端路径前缀 `/iot`（管理端 `apiBase` 之后）。实现在
`studio/lib/biz/iot/iot-device` 的 `generated/controller/IotDeviceDataController.kt`
（`routeKey = "/iot/device-data"`），低代码契约在
`studio/lib/biz/iot/iot-contracts/src/main/resources/db/migration/R__lowcode_runtime_contract_lib_biz_iot.sql`
的 `MODEL:iotDeviceData`：

| 前端文件 | 接口 |
| --- | --- |
| `IotDeviceDataApi.ts` | `/iot/device-data/{page,get?id,list-by-condition}` |

- 契约 `enabledOperations` 是 `["GET","LIST_BY_CONDITION","PAGE"]`，前端也只接这三个读接口，
  所以页面没有新增/编辑/删除按钮 —— 这是契约定死的，不是前端漏写。
- 模型字段（`listVisible: true` 的四列）：`attributeKey` 属性标识、`attributeValue` 属性值、
  `description` 说明、`uploadTime` 采集时间；默认排序 `uploadTime DESC`；查询字段只有
  `deviceId`（`EQ`）。页面左上角的「设备编号」输入框对应它。
- 后端 `featurePackageName` 是 `site.addzero.biz.iot.device`，`displayName` 是「设备遥测数据」，
  `path` 是 `/iot/device-data`（这是后端模型路径，不是前端路由 —— 本页无路由菜单）。

## 边界与门禁

- 与 `@zjarlin/iot-ui` **零耦合**：不 import 它的 `public.ts`，也不 import 它任何内部文件；
  反过来 `biz/iot` 也不再引用本包。两个包可以只装一个。
- 包内不写 `@/`（宿主别名）、不写 `admin-shell:` 前缀、不引用别的切片的内部文件。
- 宿主别名 `@iot-data` 指向本包 `frontend`，同前缀的 `@iot` 存在，所以
  `ui/vite.config.ts`、`ui/tsconfig.json`、`studio/tsconfig.json`、`scripts/feature-package-check/aliases.mjs`
  四处都必须把 `@iot-data` 排在 `@iot` **之前**：短别名会把 `@iot-data/...` 吃成 `@iot` 下的子路径。
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`，九条判定的口径见
  `studio/scripts/feature-package-check/README.md`。本包满足第 1、2、3、4、6 条；
  第 7 条不涉及（无菜单 component）；第 9 条不涉及（无锚点）。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照着翻。

## 验证

```bash
# 功能包门禁（仓库根）：本包会被计入页面包总数
node studio/scripts/feature-package-check/cli.mjs

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁的夹具回归
node --test studio/scripts/feature-package-check/index.test.mjs
```

本包**没有 `*.test.mjs`**：三个文件都是 Vue 单文件组件与一个薄 API 模块，
没有可独立单测的纯函数。补测试前不要在这里凭空引用文件名。

界面验收在 182 流水线部署后做（本机只编辑与只读静态核对，不安装、不构建）：

- 按 component `IotDeviceData/index` 直连能打开页面（侧栏不出现这一项，这是预期）；
- 「设备编号」查询命中 0 条与「真的没有数据」给出不同空态，翻页边界正确；
- 点「查看」弹只读详情，四个字段回显与列表一致，弹窗里没有编辑/删除按钮。

本机未执行 `npm ci`、构建、`typecheck` 与浏览器验收，以上界面结论只能来自 182 的部署产物。
