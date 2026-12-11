# 产品与设备功能包（@zjarlin/iot-device-ui）

在宿主的 `ui/package.json` 里声明 `@zjarlin/iot-device-ui`（`workspace:*`）即可装上「物联网 → 产品与设备」。
页面锚点是 `iot/assets/index`，路由是 `/iot/device`。同一包还提供物模型与组件库、设备装配、协议接入、实时数据、采集历史、动作和事件。

- `frontend/views/iot/assets/`：产品树、设备列表、分类与详情工作台，见[页面说明](frontend/views/iot/assets/README.md)。
- `frontend/views/iot/assembly/` 与 `ingestion/`：装配与接入的详情面板，见[装配工作台](frontend/views/iot/assembly/README.md)。
- `shared/index.ts` 与 `shared/assembly.ts`：目录、装配与接入的页面契约；请求复用 `@zjarlin/http/contract`。
- `backend/controller/`、`backend/service/` 与 `backend/runtime/`：接口、业务服务与采集、指令执行，见[装配后端](backend/assembly.md)。

市场 ID `iot/device-workspace` 与 `iot/assembly-panels` 各自保留。前者控制产品与设备页及其目录服务；后者通过 `./di` 登记同包的详情页签与组件库。页签和按钮随装配条目的 Fiber 启停，现有启停记录继续适用。

worker 的选主、采集调度、数据落库、指令执行和关停由本包负责。服务端 `./backend/worker` 提供 `attachWorker(ctx, options)`（与 REST 共享服务和会话）和 `startWorker(db, options)`（独立进程）。默认后端随 REST 启动；本地只联调接口时可设 `IOT_WORKER_ENABLED=false`。PLC 通讯由 `plc4x-ts` 完成，MQTT 和 OPC UA 由各自的协议包完成。

驱动目录、物联网概览、设备遥测查询、告警中心、规则引擎等仍是独立功能。后端装配入口不进入浏览器代码；`./standalone` 继续用于无后端消费。

## 产品/设备标识：前端派生、后端透传

`product_key` / `device_key` 在**前端**由名称派生（表单只读回显），在**后端**（本包，
旧协议写侧）则**原样透传** —— 两侧口径不同是有意的，理由见下。

- **前端**：标识由名称派生、表单只读。派生规则只有一份 ——
  `@zjarlin/ui-foundation/value/name-identifier` 的 `identifierFromName`（中文转拼音 +
  camelCase，`1号泵` → `_1HaoBeng`）。**别在本包再写一份 `toPinyinIdentifier` 或手写字符表**：
  两套规则会生成两个不同的标识，而标识落库后无法纠正。
- **后端（本包，`backend/service/grm-asset-write.ts`）**：两列都在 `PRODUCT_TEXT` /
  `DEVICE_TEXT` 里，`create` / `createMany` / `update` 一律**照 body 原样写** ——
  不派生、不 trim、不去重；显式 `null` 落 NULL，缺键则不动这一列。

**为什么后端不跟着派生**：本包后端现在是 JVM 旧协议的**翻译层**，判据是「同一请求两端
（JVM / TS）同结果」，而 JVM 的 `create` / `update` 拿什么写什么。后端自己派生会让
「接口直调」与「表单提交」两条路给出**两个不同的键**，而键一旦落库，采集绑定、告警规则、
组态点位就集体挂空且库里看不出线索。所以宿主 `AGENTS.md` 的「标识由名称派生」在
后端一侧写成**迁移期例外**；SCADA 资产那一族的「后端拒改」**没有**跟着变。

唯一性由库上的唯一索引兜底：`device_key` 是租户内唯一
（`uk_iot_device_device_key ON (tenant_id, device_key) WHERE device_key <> ''`），
撞了就是 409/500，**不再**悄悄改成 `_1HaoBeng2`。`tests/asset-key.test.ts` 六条守住
「两列都在白名单里 / 原样透传 / 不派生 / 显式 `null` 落 NULL」。

## 边界与门禁

- 宿主与其它切片只能从 `views/iot/assets/public` 取能力；不得直引
  `category/CategoryManager.vue`、`product/ProductDetail.vue` 这类内部文件
  （门禁第 5 条判跨切片/跨包直连）。
- 装配面板与组件库通过容器贡献点装入详情工作台，工作台不直接依赖面板组件或驱动。
- `@iot-device` 指向 `frontend/`；宿主所用页面路径与装配接口保持稳定。

- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`，九条判定的口径见
  `studio/scripts/feature-package-check/README.md`（1 包清单契约、2 半成品包、3 依赖声明、
  4 平行目录、5 跨切片/跨包直连、6 悬空引用、7 宿主菜单可达、8 宿主依赖可解析、
  9 页面锚点与目录登记）。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照着翻。
- 第 9 条判两件事，本包都满足（最近一次实测 `EXIT=0`）：
  **A 字段必须在注册表里** —— `index.vue` 的 `v-meta` 用了 `parentName` / `name` /
  `path` / `v-meta:id`，全部登记过；拼错的键（`mobilScreen`）会在这里红。
  **B 共享目录能推出唯一 URL** —— `物联网` 由 `iot-device`、`iot-alert`（规则引擎已并入）、
  `iot-driver` 等包供页面，页面全在 `iot/` 这一层，所以 `/iot` 由结构决定，
  不需要 `parent`。只有页面分散到不同顶层文件夹时才需要有人钉。

## 接口

后端路径前缀 `/iot`（管理端 `apiBase` 之后），实现在
`studio/lib/biz/iot/iot-device`（`routeKey` 见各 `*Controller.kt`），已在 `backend/module.yaml`
里通过 `//studio/lib/biz/iot` 装配。

| shared 服务方法 | 接口 |
| --- | --- |
| `IotDeviceService` 产品方法 | `/iot/product/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list}` |
| `IotDeviceService` 设备方法 | `/iot/device/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list}` |
| `IotDeviceService` 产品分类方法 | `/iot/product-category/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list,tree,move,change-parent}` |
| `IotDeviceService` 设备分类方法 | `/iot/device-category/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list,tree,move,change-parent}` |

HTTP 路由只定义在 `backend/http-service.ts`。宿主的 宿主注册模块里的 Cordis 插件清单 发现本包的
`./cordis-plugin` 入口并登记成市场条目（id `iot/device-workspace`，`defaultEnabled: true`）：

- **装上** → `apply()` 把 `HttpIotDeviceService` 绑进容器，页面取数开始走 `/admin-api/iot/*`；
- **卸掉** → Fiber 释放，绑定随之解绑，页面改口供为「未启用」（不画「还没有产品」那种假空态）。

`./di` 仍在，但它只导出实现类，不产生绑定：给「不跑市场、装完不卸」的宿主直接用。

- 详情页签的接口（模型/组件/接入/动作/事件/实时数据/采集历史）不在本包：它们由
  装配市场条目注册，接口见[装配后端](backend/assembly.md)。
  没装该包（或市场里把它卸掉）时这些页签**不渲染** —— 不是显示「未注册详情面板」：那句话是
  「有人想要这个页签但没注册」的信号，而这里的实情是「这个功能没装」，两者给的下一步不同。
- `/iot/device-data` 的三个读接口不归本包：调用方在 `@zjarlin/iot-data-ui`
  （`shared/IotDeviceDataService`），Controller 仍是 `IotDeviceDataController`
  （`studio/lib/biz/iot/iot-device` 的 `generated/controller`），后端不动。该包还提供
  `./standalone` 独立 npm 形态（设备采集 SPI + 一行渲染 + 路由注册），与本包的页面零耦合。
- 分类的 `tree` / `move` / `change-parent` 三个图操作接口只有分类维护抽屉会打；
  `move` 是拖拽换父级，`change-parent` 是表单里直接选上级。

## 行内操作约定

- 行内只常驻「编辑」「删除」两个基础动作（产品行给图标按钮，设备行给文本按钮），不得折叠进「更多」下拉。
- 物模型、连接、点位、试读（实时数据）都在「编辑」工作台里作为页签，行上不再给第二份入口；
  产品树的右键菜单与「⋯」按钮已整体移除，同一动作只在一个地方可点。
- 主次靠样式区分：危险动作 `type="danger"`，次级动作降透明度或缩小尺寸，不做「默认透明、悬停才出现」的隐形点击区。
- 操作列宽度按按钮实宽估足，不靠省略号或换行硬塞。
- 空态分两种：筛掉的和本来就没有的是两件事，前者给「清空筛选条件」，后者只说明原因并把动作留给头部唯一入口。

## 分类维护归属

- 产品分类与设备分类是同一件事（按名字分组的一棵可拖拽的树），实现只有一份：
  `views/iot/assets/category/CategoryManager.vue`（树 + 行内编辑/删除 + 批量删除 + 拖拽换父级）
  与 `views/iot/assets/category/CategoryForm.vue`（新增/修改 + 上级分类）。
- 两者的差异收在 `views/iot/assets/category/category-source.ts` 的 `CategorySource` 描述里：
  接口前缀、文案、以及产品分类独有的排序值（设备分类的元数据 `sortProperty` 为空）。
- 分类维护不再有独立页面/路由：`DeviceWorkspace` 的抽屉里按 `kind` 复用同一个 `CategoryManager`
  （筛选器旁的图标按钮是唯一入口，`aria-label` 区分产品/设备）；不得再长出第二套页面、表单或详情实现。
- 组态画布的筛选栏图元要「管理分类」时，宿主注入的是同一个 `CategoryManager`
  （`ui/src/main.ts` 的 `workspace.categoryManager`），不另写一份。

## 分类筛选约定

- 产品分类与设备分类是同一个控件：`@ui-kit/components/tree-cascader`
  （`studio/packages/common/ui-kit/frontend/components/tree-cascader`），两栏只换数据源与筛选归属，
  不得各写一份级联器；组态筛选栏图元 `page-filter-bar` 用的是同一个控件。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮，不另起一行，也不在控件内重复给入口。

## 独立消费（`./standalone`）：引入即用，无需后端

同一个包既能装进宿主市场热插拔，也能被任意 Vue 3 应用直接消费 —— 页面与服务契约是同一份，
差别只在数据层由谁提供。

**怎么拿到它（现状，别写错）**：本包是 `"private": true` 的工作区包，**npm 上取不到**
（`npm view @zjarlin/iot-device-ui` 是 404）。当前只有两条路：

```bash
# A) 同仓/同工作区：bun workspaces
"@zjarlin/iot-device-ui": "workspace:*"

# B) 跨仓：bun pm pack 出 tgz，消费方以 file:vendor/<name>.tgz 依赖
cd studio/packages/biz/iot-device && bun pm pack
```

真要让外人 `npm i`，得先做一件本包没做的事：`private: false` + 把 `.vue` / `.ts` 编译成
`dist/`（宿主 Node 的类型剥离不支持 `node_modules` 下的 `.ts`，源码 exports 只在 workspace 内有效，
与 `@zjarlin/permission-meta` 是同一个约束与同一套 `bun pm pack` 接法）。在那之前，
本节其余内容说的是**装配方式**，不是「已经发布的 npm 包」。

```ts
// 最小用法：一行，数据存 localStorage
import { createIotDeviceWorkspace } from '@zjarlin/iot-device-ui/standalone'
app.use(createIotDeviceWorkspace())

// 接自己的数据库：给一个 { load, save } 就够（IndexedDB / SQLite WASM / 自己的后端都行）
app.use(
  createIotDeviceWorkspace({
    store: {
      load: () => db.get('iot-snapshot'),
      save: (snapshot) => db.put('iot-snapshot', snapshot)
    }
  })
)
```

也可以用组件形态：`<ZjarlinIotDeviceWorkspace />`（自建容器、挂两次就是两份互不干扰的数据）。

| 选项 | 缺省 | 说明 |
|---|---|---|
| `store` | `localStorage` | `{ load(): Promise<IotDeviceSnapshot>, save(s): Promise<void> }` |
| `initial` | 内置演示数据 | 快照**首次种子**；不是「永远这份数据」（用内存存储会让「保存成功、刷新丢了」） |
| `storageKey` | `zjarlin:iot-device` | 仅在用默认 `localStorage` 适配器时生效 |
| `service` | — | 整体替换数据实现，给了就不再使用 `store` / `initial` |
| `dict` | 内置 `common_status` 启用/停用 | `(dictType) => { label, value, colorType? }[]` |
| `translate` / `mobile` | 共享壳中文词表 / 桌面版式 | 文案兜底与视口假设 |

它自带一个**只服务于本功能**的容器，把 `HOST_DICT` / `HOST_I18N` / `HOST_PERMISSION` /
`HOST_VIEWPORT` / `UploadFileApi` 绑成能跑的最小实现 —— 消费方**不需要**先装
`@zjarlin/cordis-ext`、`system-dict`、`system-permission`。上传在独立形态下会明确报错
（「独立模式未配置文件上传」），不会毫无反应。

验收：`ui/scripts/verify-iot-device-standalone.mjs`（6 项断言：一行入口渲染完整功能、
零后端请求、读路径真的走服务、搜索真的过滤、写路径落进同一份存储、控制台干净）。

## 单组件预览（已移除，2026-12-02）

本包曾有三件预览脚手架：`preview.config.ts`、`PreviewWrapper.vue`、`link-host-modules.mjs`。
现在**全部删除**，不要再加回来。

为什么不修而删：

1. **它们从来没跑起来过。** 2026-11-25 那次搬迁把包从 `packages/biz/iot-device/` 挪到
   `packages/biz/iot/iot-device/`（深了一层），`preview.config.ts` 里的 `fileURLToPath` 相对深度
   没跟着改：`@/` 与 `fs.allow` 指向 `studio/ui/src`、`@ui-kit` 指向 `studio/packages/biz/common/ui-kit`、
   `@zjarlin/system-dict-ui` / `system-permission` / `i18n` 全部指向不存在的目录。
   `link-host-modules.mjs` 硬编码 `../../../../ui/node_modules`（实际解析成 `studio/ui/node_modules`），
   在仓库根跑直接 `没链到 vue，Preview.js 仍然认不出本工程` 退出 1。
   仓库 2026-11 又切成 hoisted 布局（依赖在仓库根 `node_modules`），它抄的软链策略也一起过期了。

2. **零 typecheck 覆盖。** 本包 `tsconfig.json` 只 include `backend/**` 与 `shared/index.ts`；
   `studio/tsconfig.json` 把本包列进 `exclude`；`ui/tsconfig.json` 的 `include` 也不收。
   于是这两份配置腐化了好几个提交，**没有任何一道门禁会红**。

3. **位置反了。** 装配知识归宿主：本仓只有一处落点 —— `ui/scripts/component-shots/`
   （`Harness.vue` + `mount.ts` + `fixtures/host.ts`，真字典 / 真权限 / 真图标 / 真上传，
   在 Chromium 里真挂载并出图；`?case=<id>` 选中用例）。
   在业务包根再手抄一遍 Element Plus、`$hasPermi`、`SYSTEM_SERVICES` 空传输，等于让包反向依赖
   `ui/` 的目录形状与依赖布局 —— 与 `studio/AGENTS.md`「内核插件跟着能力包走、宿主 `ui/src/` 不留插件清单」同一判据的反面。

4. **会进制品。** 本包没有 `files` 白名单，`npm pack` 会把这三件（约 9kB）一起带给跨仓消费方。

需要单组件预览时：

- 想看真实宿主形态 / 截图 → 往 `ui/scripts/component-shots/cases/` 加一条用例（`cases/catalog.mjs`
  登记元数据、`cases/index.ts` 写挂载），夹具已经备好；`node scripts/component-shots/shoot.mjs <id>` 只出这一张。
- 端口缺什么就在 `fixtures/host.ts` 里装对应的夹具，**不要**在用例的挂载函数里现写绑定。
- **不要**把 `preview.config.ts` / `PreviewWrapper.vue` 放回 `packages/**` 包根：`frontend-architecture-check`
  的规则 A/B 现在没有按文件名的豁免，放回去会直接判红（见 `scripts/frontend-architecture-check/rules.mjs`
  顶部那段说明与 R5.1 / R5.3 两条回归用例）。

## 验证

```bash
# 类型（宿主侧，含页面包）
cd ui && bun run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

182 上另跑（本地可跑静态门禁与类型检查；需要页面目录扫描与真实菜单的部分在 182）：

```bash
cd ui && bun run test:catalog   # 跑共享的 page-catalog 扫描器测试（permission-meta + 导航鉴权）
```

`test:catalog` 跑的是**扫描器本身**的用例（`studio/packages/common/infra-ui/permission-meta/test/page-catalog.test.ts`
与 `ui-kit` 的 `access.test.ts`），不是本包的锚点快照：它能证明「`v-meta` + 包配置」的解析规则没坏，
不能证明本包这两条页面的名字/路径没被人改过。要后者只能看 diff 与 182 上的实际菜单。

- 包内单测覆盖设备目录、标识、装配、运行时及协议配置（仓库根执行）。

  ```bash
  bun run --cwd studio/packages/biz/iot/iot-device test
  ```

- `ui/scripts/verify-retired-route.mjs` 的夹具菜单里有 `iot/assets/index`，但它验的是
  **宿主兜底路由**（旧收藏进来不落 404 卡片，需要 `ui/dist`，在 182 跑），
  不是「产品与设备」这个页面本身。不要拿它的通过当本包的界面证据。
- 界面验收在 182 流水线部署后做：产品与设备能建产品/设备并维护分类树（新建、改名、拖拽换父级、
  批量删除）、设备详情能进七个页签、筛选命中 0 与「真的没有」两种空态给出不同提示、
  组件库抽屉能打开。（设备遥测数据的界面验收在 `@zjarlin/iot-data-ui`，不在本包。）
- 本包的 `frontend/views/**` 与 `backend/**` 不在 `ui/tsconfig.json` 的 include 内（它只覆盖
  `ui/src`），`studio/tsconfig.json` 也明确 exclude 了 `packages/biz/iot-device`，所以
  `ui` 的 `bun run typecheck` **不检查本包源码**。要覆盖本包，跑夹具的 tsconfig（它们从
  `standalone/` 与 `views/**` 逐级 import 进来）：

  ```bash
  cd ui
  bun x --no-install vue-tsc --noEmit -p scripts/iot-device-standalone/tsconfig.json   # 覆盖 standalone/ 与页面
  bun x --no-install vue-tsc --noEmit -p scripts/iot-hotplug/tsconfig.json            # 覆盖热插拔夹具涉及的全部源码
  ```

  这两条是**目前唯一会真的检查本包类型**的命令，改完必须跑。历史上正因为两边都排除，
  `DeviceWorkspace.vue` 里一个不存在的 `TreeRow` 类型能一直不报错。
- 浏览器验收（本地即可跑，不需要 182；下面两条也是 182 流水线的构建步骤）：

  ```bash
  cd ui
  bun run test:iot-hotplug:browser            # 热插拔：装卸真的改变行为，7 项
  bun run test:iot-device-standalone:browser  # 独立消费：一行入口 + 零后端请求，6 项
  ```

  `verify-iot-hotplug.mjs` 的已知边界：`virtual:page-catalog` 是**构建期**产物，卸载后菜单路由
  仍然存在，点进去看到的是「未启用」而不是 403。路由是 URL 层的事，与装卸无关。
- 界面结论只能来自 182 上的部署产物；本地那两条**浏览器夹具**证明的是「这个包装/卸/独立挂载
  的行为正确」，不是「线上页面已经这样」。门禁（`feature-package-check`、
  `frontend-architecture-check`）是纯静态判定，同样不代替界面验收。
