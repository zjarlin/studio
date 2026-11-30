# 示例：首页概览（多文件 Vue 图元）

首页正式入口是 `studio/packages/biz/scada-runtime/frontend/views/scada/home/index.vue`。页面身份配置为菜单组件
`ApplicationHome`、路径 `/home`、权限 `scada:page:home_overview:view`；页面内容通过 `PublishedPage`
请求 `GET /iot/scada-asset/pages/home_overview`，优先运行当前租户发布快照、未发布时回退全局默认快照。旧的
`ui/src/pages/home/index.vue` 已移除。

七文件源码包的入口是 `Main.vue`。源码包 v1 负责编译、npm 静态内联、画布运行和浏览器验收；
发布页加载、菜单采集与角色授权由 Studio 首页视图和宿主菜单装配负责。

## 文件怎么分

| 文件 | 职责 |
| --- | --- |
| `Main.vue` | 入口：接收 `title/subtitle/label/onlinePoints/entries/tips`，发出 `open`，拼装三个子组件。 |
| `components/HomeWelcome.vue` | 欢迎卡、运行状态和纯 CSS 插画。 |
| `components/QuickEntryCard.vue` | 快捷入口卡与点击事件。 |
| `components/WorkspaceTips.vue` | 底部三栏使用提示。 |
| `components/AppIcon.vue` | 从精确锁定的 Element Plus 图标包选择图标。 |
| `data/home-content.ts` | 入口类型和静态文案。 |
| `styles/home.css` | 整页布局、背景与 ≤480px 紧凑档。 |

## 组件契约

- 设计视口：`1024×640`，画布按 `8:5` 等比缩放显示。
- 输入：`title?: string`、`subtitle?: string`、`label?: string`、`onlinePoints?: number`、
  `entries?: HomeEntry[]`、`tips?: WorkspaceTip[]`。画布节点的 `config.componentProps` 与预览参数共用这套字段。
- 默认值：`title='欢迎回来'`、`subtitle='水质处理数字孪生平台 · 全链路运行正常'`、`label='示例水厂'`；
  `onlinePoints` 缺失或不是有限数值时不显示点位状态，`entries` / `tips` 缺失或为空数组时使用源码包静态配置。
- 输出：`QuickEntryCard.open` → `Main.open` → 沙箱 `scada.emitComponent('open', args)` →
  画布 `CHANGE` 事件：`{source:'component', event:'open', args:[path]}`。
- `componentProps.label` 控制欢迎卡中的厂站名，空白值回退 `示例水厂`；`onlinePoints` 只接受有限数值，并取整、钳制为非负值。
- 图元盒小于 `481px` 时进入紧凑档，只保留欢迎卡。

## npm 依赖

`@element-plus/icons-vue` 精确锁定为 `2.3.1`，并写入源码包的 `npmDependencies`。编译期会下载、
静态内联并记录版本与 SHA256 完整性锁；运行时不访问 npm 或 CDN。

验收同时覆盖两条负向约束：未声明 npm 依赖时必须拒绝编译；编译产物内联模块与 npm 锁不一致时必须拒绝运行。

## 全局资产、发布页与菜单

首页图元是所有租户共享的定义资产，固定身份为：

```text
code:       custom_home_overview
asset id:   681510150000000001
history id: 681510150000000002
tenant_id:  0
revision:   1
bytes:      390825
sha256:     9bf181c9932e00bf1fbb03efb1204e2b120259930cd09616ade9dabd85e85986
```

种子迁移同时提供 PostgreSQL 与 SQLite 版本：

- `studio/lib/biz/iot/iot-scada/src/main/resources/db/migration/V20261115_020000__seed_home_overview_symbol.sql`
- `studio/lib/biz/iot/iot-scada/src/main/resources/db/migration-sqlite/V20261115_020000__seed_home_overview_symbol.sql`

两个迁移只在该 code 没有有效图元时插入资产，并且仅在首次插入时写 CREATE 历史。重复 Flyway migrate
或直接重复执行种子 SQL 都不新增资产与历史。

运行时链路：

```text
ApplicationHome (/home, scada:page:home_overview:view)
  -> GET /iot/scada-asset/pages/home_overview
  -> PublishedPage 运行发布快照中的 SCREEN 与全局 SYMBOL
```

首页不从 `/iot/scada-asset/symbols` 直接读取运行资产。`GET/PUT /iot/scada-asset/symbols`
读取、写入与管理权限统一为 `scada:symbol:access`、`scada:engineering:access` 或 `*:*`；
共享图库菜单是否出现由角色授权决定。图元定义使用 `tenant_id=0` 跨租户共享。

发布页读取要求明确的租户上下文，并接受 `scada:page:<code>:view`、`scada:engineering:access`
或 `*:*`。`home_overview` 优先读取当前租户发布版本，没有时回退 `tenant_id=0` 的应用默认发布页；
历史查询与发布、回滚管理入口要求 `scada:engineering:access` 或 `*:*`；发布和回滚会追加版本。

前端首次读取资产库前调用 `POST /iot/scada-asset/default-apis`。该初始化只补当前租户缺失的四个内置接口声明，
不覆盖、不恢复、不复活同名资产；code 或 name 任一被占用（包括回收站记录）时跳过对应项。
只有实际新增时才推进租户修订，并继续受单租户最多 500 个接口资产的上限约束：

- `scada_page_read`：`GET /iot/scada-asset/pages/{{code}}`
- `scada_page_history`：`GET /iot/scada-asset/pages/{{code}}/history`
- `scada_page_publish`：`POST /iot/scada-asset/pages`
- `scada_page_rollback`：`POST /iot/scada-asset/pages/{{code}}/rollback`

## 验收

`verify-home-overview-symbol` 从磁盘读取七个文件，走真实 `compileSourcePackageWithNpm`，把生成图元放进
`DrawingCanvas` 与 `HtmlLiveLayer`，并检查菜单目录和真实 `ApplicationHome` 对发布页的渲染。它证明源码包
编译、画布运行、交互、错误边界及页面固定身份；宿主端的真实侧栏授权、未授权直达拦截和跨租户行为必须由
`verify-home-overview-menu` 证明。

```bash
cd ui
bun run verify:home-overview-symbol
bun run verify:home-overview-menu
```

`verify-home-overview-menu` 的验收范围包括：菜单同步只有一个 `ApplicationHome`，路径为 `/home`，
权限为 `scada:page:home_overview:view`；超管和已授权角色能从侧栏进入首页并请求
`GET /iot/scada-asset/pages/home_overview`；未授权角色看不到入口，直达也不请求发布资产；两个租户收到
同一菜单和同一全局发布页资产。

## 最终验收结果

2026-11-15 已在交付工作区完成以下验收：

- `ui` 正式构建通过，包含 `vue-tsc`、页面目录生成和 `vite build`。
- 图元验收 10/10 通过。证据在 `ui/artifacts/home-overview-symbol/checks.json`，覆盖七文件源码包、
  `@element-plus/icons-vue@2.3.1` 编译期内联、1024×640 画布、真实菜单导航、加载/错误/重试、卸载竞态、
  零页面异常、零 console error 和零外网请求。
- 菜单权限验收 16/16 通过。证据在 `ui/artifacts/home-overview-menu/checks.json`，证明同步载荷只有一个
  `ApplicationHome`，超管和授权角色可进入 `/home`，未授权角色不可见且直达回退 `/user/profile` 时不请求
  首页资产，租户 2001 与 2002 共用同一菜单和图元身份。
- Kotlin `iot-scada` 测试 170/170 通过；`HomeOverviewSeedMigrationTest` 的两项种子用例均通过，覆盖重复迁移
  不新增资产或历史，以及已有同 code 图元时保留原身份与内容。
- 旧入口 `ui/src/pages/home/index.vue` 已删除；旧首页菜单、权限和别名扫描无残留。
