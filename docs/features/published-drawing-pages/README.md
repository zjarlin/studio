# 图纸发布为侧栏页面

**状态：2026-11-13 部分实现，未运行验收，未部署。**

目标链路：保存图纸 → 发布固定版本 → 登记侧栏菜单 → 按页面权限运行 → 显式发布更新或回滚。与[一切皆图元](../everything-is-symbol/README.md)的组合、状态和弹窗能力互补，不代表整个系统已完成自举。

## 已写入的实现

- `iot-scada/ScadaPageStore` 在租户资产锁内读取草稿，核对资产修订与页面发布修订，追加不可变 JSON 版本。回滚复制历史内容为新版本，不改草稿。
- 快照包括入口 SCREEN、它引用的自定义 SYMBOL、直接绑定的 VARIABLE；内联 `symbolSnapshot` 和组合 `definitions` 保留固定内容。发布时复用图纸引用校验，依赖缺失拒绝发布。未使用图库不会进入发布响应。
- 读取发布页面只查询发布表，不调用租户 `/state` 下载资产全集。历史接口仅返回最近 100 条摘要。发布载荷上限 16 MiB。
- 权限：发布、历史、回滚需要工程权限；读取需要 `scada:page:<code>:view`、工程权限或超级权限。所有读取和写入按当前租户隔离。
- `PublishPageDialog` 提供发布、回滚、单独登记菜单。菜单路径 `/scada/published/<code>`，组件 `scada/published/index`；通过现有菜单与角色管理调整目录、排序、授权。
- `PublishedPage` 将快照交给现有 `ProjectDrawing` 运行器。租户或登录身份变化会丢弃旧响应；被 KeepAlive 隐藏时卸载运行器，重新激活再读取发布版。
- 同一组件的多个菜单使用独立路由名，避免 Vue Router 后注册者覆盖先注册者；宿主与 CLI 模板同步修改。
- PostgreSQL、SQLite 各新增 `V20261113_234500__scada_page_release.sql`，未修改历史迁移。

## 明确边界与未完成项

- 固定的是图纸与展示依赖；设备数据、接口、后端脚本和流程仍调用当前服务，不承诺整套业务代码版本冻结。读取页面权限也不替代设备写入、接口调用等既有权限。
- 本切片只运行二维入口。跨图纸导航显示明确提示，尚未把导航目标解析为另一份发布页面。
- 页面仍复用现有运行器及其依赖，编辑器/运行器代码尚未拆包；当前变量轮询仍走既有运行时接口。不能把减少首屏资产下载说成整体运行开销已解决。
- 组合图元内联定义暂未做跨实例/跨发布版本的内容寻址去重；重复实例仍有各自的渲染、状态和订阅成本。后续需要分开度量下载、编译、实例数量、轮询与回收。
- 加菜单前查询 `/system/menu/list` 避免常规重复点击；尚无服务端原子幂等创建，两个客户端同时创建仍需后端菜单唯一性治理。移动过菜单后不要再次登记同一页面。新增菜单需要宿主刷新权限/菜单后才能出现。
- 角色授权沿用现有管理操作，不因发布自动扩大用户权限。
- 尚无 ETag/按版本缓存、发布清理策略、依赖预编译、跨页运行状态契约和编辑器自举。

## 已新增的验收入口（全部待执行）

在 **182 TeamCity 的隔离检出/测试库**执行；禁止对生产数据库做发布实验，本机不运行应用、测试、构建或数据库。

1. 宿主根目录 `./studio/kotlin test -m iot-scada`：新增 `ScadaPageStoreTest` 覆盖依赖裁剪、缺失依赖、SQLite 发布/回滚/CAS、权限、租户隔离与连接重开；既有真实 Controller 测试新增发布端点用例。
2. 使用隔离 PostgreSQL 测试凭据设置 `IOT_TEST_JDBC_URL`、`IOT_TEST_DB_USER`、`IOT_TEST_DB_PASSWORD` 后执行同命令。`PostgresScadaAssetTest` 加载新增 PG 迁移并调用相同发布契约断言；未提供环境变量时会跳过，不能记录为 PG 通过。
3. `cd ui && npm run test:published-pages:types && npm run test:published-pages:browser`。浏览器脚本复用生产组件，仅在 HTTP 边界使用夹具，覆盖发布点击、菜单防重复、两个页面切换、回退/刷新、KeepAlive 停止轮询及错误重试。它不替代真实后端或生产集成验收，也未直接覆盖宿主 `installMenuRoutes`。
4. 负样本：`node scripts/verify-published-pages.mjs --negative-missing-snapshot` 必须非零退出；确认浏览器真的拒绝没有图纸的发布响应。用 `PUBLISHED_PAGE_ARTIFACTS` 分开存放正负样本结果；`CHROMIUM_PATH` 指定构建机浏览器。
5. 宿主原有 `npm test`、`npm run test:catalog`、`npm run build`；CLI 模板独立生成后的安装、检查和构建；真实宿主两个发布菜单并存、普通角色授权/拒绝、刷新菜单及发布回滚的集成验收仍待做。

证据默认写入 `ui/artifacts/published-pages/results.json` 与 `published-alpha.png`。当前没有这些运行结果，不标记通过。

## 本轮静态证据与阻塞

- 本机只进行了源码阅读、格式整理、JS 语法/差异检查；这些不证明运行正确。
- 182 TCP 可达，SSH 公钥认证成功后命令会话超时（绕过本机 SSH 配置、连接复用和 agent 后仍复现）；TeamCity REST 未认证请求返回 401，Chrome 打开构建详情页导航超时，未获得可执行验收通道。
- 未为此重启服务、触发部署、修改生产发布数据或调整基础设施权限。
