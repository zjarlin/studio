# 驱动运行时

运行期 PLC4X 驱动的作者工作台：一页**瀑布阵列**看「内置驱动 + 持久化声明」，每张卡片带
驱动族图标；一个抽屉负责模板、TypeScript 编辑、服务端校验、草稿保存与启停。

路由由目录位置推导为 `/iot/driver/runtime`，菜单名「驱动运行时」挂在「物联网」下。
页面根节点的 `v-meta="{ parentName: '物联网', name: '驱动运行时' }"` 是菜单声明的唯一来源；
超管登录后的 `POST /system/menu/metadata/sync` 会把它物化到 `system_menu`。

**唯一的菜单迁移**是 `V20270135_100000__enable_iot_driver_runtime_menu.sql`，它不建行，
只修「页面对、侧栏没有」：全新安装上父目录 4000「物联网」被
`V20261101_100000__flatten_application_navigation.sql` 固定成 `visible = false`，
`buildNavigation()` 会在父目录不可见时把整支子树剪掉 —— 路由装了、直链能开、侧栏没入口。
这条迁移把 4000 与页面行点亮，并清掉元数据覆盖里钉死的 `visible: false`（否则下一轮同步
会把它翻回隐藏），三段守卫在违规时直接抛错回滚。

## 瀑布阵列与驱动族图标

页面主体不是等高表格，而是**瀑布阵列**：`index.vue` 用 `matchMedia` 断点决定列数
（≥1440px 4 列、≥1120px 3 列、≥720px 2 列、更窄 1 列），把排好序的行**轮流发牌**到各列。
每列是一条独立的 flex 纵向流，列顶用内联 `--cascade: 16px × 列号` 阶梯下沉；卡片高度随内容
（坏声明提示、运行期版本行）自然不等，列的底边也就参差。不用 CSS `column-count`，因为它
既不能整列下沉，也拿不到「这一张属于第几列」。行数少于列数时不渲染空列。

- **族只由协议名前缀推导**（`driver-icons.ts` 的 `driverFamilyOf`）：不落库、不进 VO，
  作者不可覆盖。同一族不会因改名换图标，未知协议一律落「自定义驱动」。族顺序固定为
  自定义 → Modbus → Siemens S7 → 三菱 MELSEC → 欧姆龙 FINS → GE SRTP → OPC UA → MQTT。
- **图标是几何字形，不是品牌位图**：品牌色底 + 内联 `<svg><path>`，跟随主题；仓里没有厂商
  授权资产，也不用 `v-html`。20px 的筛选 chip 与 44px 的卡片图标共用 `DriverIcon.vue`。
- **族筛选条**带图标与计数，再点一次当前族回到「全部」；族筛选与关键字 / 来源 / 状态筛选叠加。
- **排序**：族序 → 运行期行在前 → 协议名升序，刷新之间卡片不会跳位。

## 真源与边界

- **行**来自 `GET /iot/driver/runtime/list`：后端把内置注册表与持久化声明合并后返回。
  页面不 import `@zjarlin/plc4x-ts` 的协议表，也不在前端缓存第二份运行期状态。
- **运行期真源**是持久化声明加采集 worker 的注册表，不是这面卡片墙。卡片只描述
  「声明存在 / 已启用 / 声明无法解析」，**不显示连接健康或采集心跳**：VO 里没有这些字段，
  用启用状态冒充在线会让现场误判。
- **源码**只在 `GET /iot/driver/runtime/get` 返回；列表不携带正文，避免打开页时拉整批源码。
- **坏声明行**仍出现在阵列里：`transportKind` / `capabilities` / `descriptor` 缺省，页面显示
  「—」与「声明未解析」，不补造 `tcp`、0 能力或空描述符。该行只能编辑源码或删除，不能启用。
- **信任边界**：源码由 `loadDriverSource()` 在采集 worker 的主进程里执行，能访问宿主全局对象、
  `Bun` API、环境变量与任意 socket。当前实现面向受信运维；页面在启用前二次确认，并在抽屉顶部
  常驻提示。非受信作者需要受限 worker / isolate，那是另一套执行模型，不能靠前端包装假装实现。

## 交互

| 动作 | 行为 |
| --- | --- |
| 筛选 | 客户端按协议 / 名称关键字、来源、状态过滤；列表规模小，不分页 |
| 新建 | 打开抽屉时取 `GET /iot/driver/runtime/template`，模板与 `source-driver.ts` 同源 |
| 编辑 | 仅运行期行；`GET .../get?id=` 取源码与当前版本 |
| 校验 | `POST /iot/driver/runtime/validate`，失败返回 200 + `valid:false`，页面只展示结果 |
| 保存 | 必须先校验**当前这份源码**；`POST /iot/driver/runtime` 或 `PUT ...?id=` 写草稿 |
| 启用 | 仅运行期行且声明无异常；确认信任边界后 `POST .../enable?id=`，服务端重新校验 |
| 停用 | `POST .../disable?id=` |
| 删除 | 仅已停用行；`DELETE ...?id=`，启用行后端返回 409 |

内置行（`id` 以 `builtin:` 开头）恒只读，不出现编辑、启停、删除按钮。新建 / 更新请求体只有
`{ name?, source }`；协议名由源码工厂返回值决定，页面不另填一份，避免「登记协议」与
「实际注册协议」分叉。

保存源码变更会提升版本并强制停用；源码相同则保留启用状态（由后端判定）。启用动作会重新校验。
采集 worker 在启动时同步读取一次已启用声明，之后按 `WORKER` 的刷新周期（默认 10 秒）比对
`version` / `hash`，换掉变更行并关闭被移除协议上的旧连接；装失败的一条只跳过自己，
旧注册表继续服务。页面只描述声明层状态，设备在线与否由采集遥测给出。

启用后的协议会进入三处：驱动运行时阵列（含源码与版本）、`/iot/driver` 目录与试连/匹配、
以及组件页的协议下拉；装配保存时按同一份声明做协议码比较，并把点位地址交给该驱动的
`convertAddress()` 换算。一条声明损坏时，请求侧目录跳过该行，采集 worker 则拒绝启动
并在消息里带协议名 —— 两边对坏数据的处置不同是有意的，前者保页面可用，后者防静默少装。

## 权限

| 能力 | 权限 |
| --- | --- |
| 查看阵列、取模板 | 登录即可（`list` / `get` / `template` 只读） |
| 校验、新建、更新、启停、删除 | `iot:driver:manage` |

校验也执行工厂，因此同样要求管理权限。只读账号看得到阵列与模板，看不到写操作按钮；
按钮用 `v-if` 与 `canManage` 做双层门控，并在 `v-meta` 上登记同一个权限码给菜单目录，
后端仍是最终判定。超级管理员的 `*:*:*` 通配由宿主权限判定放行。

`v-meta` 按钮只登记一次权限码（编辑 / 新建 / 启用 / 停用 / 删除），刷新与重置筛选保持登录可读。
页面目录采集现在能直接给角色分配 `iot:driver:manage`，不需要手工补按钮行。

## 文件

| 文件 | 职责 |
| --- | --- |
| `index.vue` | 瀑布阵列分列、族筛选条、筛选 / 启停 / 删除确认、抽屉装配 |
| `DriverTile.vue` | 单张驱动卡：族图标、来源 / 传输 / 族标签、能力、连接声明、运行期版本、`#actions` 插槽 |
| `DriverIcon.vue` | 品牌色底 + 几何字形图标；只接收已解析的族，不自己看协议名 |
| `driver-icons.ts` | 协议名前缀 → 驱动族的唯一映射、字形、族顺序与计数 |
| `DriverSourceDrawer.vue` | 模板加载、源码编辑、校验结果、保存 |
| `DriverSourceEditor.vue` | Monaco 的懒加载、加载期 textarea 兜底、行级诊断标记 |
| `monaco-setup.ts` | Monaco 与 TypeScript worker、作者辅助类型 |
| `driver-runtime-view.ts` | 纯展示规则：筛选、族分组、瀑布排序与分列、状态文案、能力标签、按钮可用性 |

## API 契约

```ts
RuntimeDriverService {
  list(): Promise<RuntimeDriverVO[]>
  get(id): Promise<RuntimeDriverVO>          // 运行期行带 source；内置 id 404
  template(): Promise<string>
  validate({ source }): Promise<RuntimeDriverValidationVO>
  create({ name?, source }): Promise<RuntimeDriverVO>
  update(id, { name?, source }): Promise<RuntimeDriverVO>
  enable(id): Promise<RuntimeDriverVO>
  disable(id): Promise<RuntimeDriverVO>
  remove(id): Promise<void>
}
```

错误语义：重复协议或删除已启用行 → 409；非法源码 / 内置 id / 协议变更 → 400；
未登录 → 401；无 `iot:driver:manage` → 403。页面把服务端错误原样展示，不把 409 改写成成功提示。

## 验证

```bash
cd studio/packages/biz/iot/iot-driver
bun run test        # 含 driver-runtime-view.test.ts / driver-icons.test.ts
bun run typecheck   # 只覆盖 backend/** 与 shared/index.ts

cd ui
bun run prepare:page-catalog
bunx vue-tsc --noEmit -p tsconfig.pages.json

cd /path/to/repo
node studio/scripts/feature-package-check/cli.mjs
node ui/scripts/verify-page-catalog.mjs
```

本页已通过 `bun run test` 与 `bun run typecheck`；宿主 `vue-tsc` 对
`frontend/views/iot/driver/runtime/**` 无报错，剩余报错都在别的包。页面目录采集器识别到
「驱动运行时」与五个带 `iot:driver:manage` 的按钮，`node ui/scripts/verify-page-catalog.mjs` 通过。

浏览器实测（1600×1200）：16 张卡片、4 列，列顶按 `--cascade` 逐列下沉 16px；族筛选条读出
`全部 16 / 自定义驱动 1 / Modbus 6 / Siemens S7 2 / 三菱 MELSEC 4 / 欧姆龙 FINS 2 / GE SRTP 1`。

### 运行期控制器的接线状态

`/iot/driver/runtime` 九条端点已由 `RuntimeDriverController` 注册（`iot:driver:manage`
写权限），并进入宿主 controllers bundle；SQLite 与 PostgreSQL 两条迁移都已存在，
服务层在两种方言上各有真实库用例（`backend-ts/tests/database/iot-driver-source.test.ts`，
PostgreSQL 一份在本机探针不可达时会跳过）。

**未验收**：真实浏览器里的 Monaco 加载与编辑、182 TeamCity 部署与迁移回放、生产菜单同步、
以及对着真实 PLC 设备完成一次采集会话。这些需要独立后端、采集 worker 与现场设备，
本机静态检查与 SQLite 用例不能替代。页面不伪造离线/在线状态。
