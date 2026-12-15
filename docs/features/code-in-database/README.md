# 将代码存入数据库

## 最高优先级：现有界面全部图元化（2026-11-13 用户追加）

用户要求：多文件图元编译器可引入 npm 依赖；现有界面及其组件全部变为可编辑图元，在 Canvas 上完成对应图纸；接口在接口库登记并实际接通。图元是全局共享资产，不再按租户隔离，图元菜单由角色授权。此要求优先于下文早期切片中“仅 Vue/ECharts”“暂不迁移页面”和图元租户隔离的限制；业务数据、接口执行及业务授权不因此公开。

完整交付项（任一未验收都不能宣称此 feature 完成）：

1. 多文件源码、精确 npm 版本、传递依赖和实际编译产物保存重开，编译失败保留草稿；不以宿主组件键、旧页面 iframe 或截图替代源码资产。
2. 全局图元目录及创建、编辑、历史、固定版本、归档恢复、引用保护、导入导出；无租户上下文仍可用，同一菜单角色能在不同租户看到同一资产。PG/SQLite 的旧资产身份和内容保留，冲突必须明确处理。
3. 从真实代码入口和依赖闭包生成全量清单，逐项迁移所有现有 Vue/TSX 界面与组件，保留交互、视觉、路由、权限和数据行为；不能只迁移容易编译的样例。
4. 每个界面有已保存、可运行的 Canvas 图纸，图元可放置、操作、缩放和卸载；数据库源码图元的原生绘制与 DOM 回退分别验收。
5. 现有 API 调用登记为真实接口库资产并接入图元，参数、响应、认证及当前业务上下文明确；规划 JSON 或未适配的相对 URL 不算已接通。
6. 全量覆盖统计、真实数据库往返、角色授权、浏览器输入与 Canvas 绘制证据齐全后，再替换入口及删除被资产替代的重复实现。

### 源码退役门槛与 2026-11-15 断点

用户已授权：页面满足多文件图元、可用菜单和完整验收后，可以直接删除被替代的源码。删除前必须同时具备以下证据，任何一项缺失都只保留源码和缺口记录：

1. 图元保存的是对应真实入口的多文件源码包，入口、子组件、样式、静态资源、精确 npm 版本与实际编译产物均可保存重开；源码不再依赖待删除文件。
2. 通过已发布 SCREEN 的固定版本在 Canvas 图纸中运行，真实页面行为和视觉已与迁移前基线逐项对照；编译成功或局部组件预览不算。
3. 页面所需 API 已登记为接口资产，测试环境中的真实请求携带正确租户与认证上下文，并且能回溯到接口资产；夹具资源不能冒充生产资源配置。
4. 菜单已实际发布到 `/scada/published/<code>`，使用对应权限码完成“获准角色可见、未获准角色不可见/不可访问”，并覆盖两个租户仍看到同一全局图元。通用菜单持久化测试不能替代目标页面的授权证据。
5. 182 隔离环境的数据库关闭重开、浏览器输入、Canvas 绘制、失败与卸载路径全部通过，证据绑定最终资产哈希。
6. 删除前做仓库引用审计，确认除该实现自身、历史证据和待删迁移说明外没有消费者；宿主入口替换后可回滚，业务授权和通用运行基础设施继续保留。

截至 2026-11-15，首页已经达到全部源码退役门槛，Profile 尚未达到：

- 首页已有 7 文件全局图元、精确 `@element-plus/icons-vue@2.3.1`、真实编译产物和 DrawingCanvas/宿主链路 10/10 证据；菜单浏览器验收 16/16，覆盖超管、获准角色、未获准角色、租户 A 与租户 B 共用同一全局图元，以及未授权直达回退 `/user/profile`。持久化角色菜单测试另以真实 SQLite + Jimmer 通过 1/1，证明授权显式、跨租户共享同一菜单 ID、重复同步不丢授权且停用后不可见。`ui/src/pages/home/index.vue` 已删除，正式入口保留在 `studio/packages/biz/scada-runtime/frontend/views/scada/home/index.vue`，由已发布 SCREEN 加载数据库中的多文件图元。
- Profile 的 19 文件源码包已有 10/10 浏览器与数据库证据，但 `ui/src/pages/user/profile.vue` 仍直接导入 `PersonalCenter.vue`，也没有独立的目标菜单角色授权证明，不能删除该实现。`studio/packages/system/system-user/frontend/views/Profile/**` 是另一套旧实现，不能套用此次 Profile 的产物或浏览器证据。
- 迁移器原先在源码文件删除时直接读取磁盘并报 `ENOENT`，导致“已归档但已退役”的源码无法重建。`studio/scripts/page-symbols/archive-source.mjs` 现会仅对已登记且无显式覆盖的文件从 immutable 原稿归档恢复，并校验 SHA-256；显式覆盖稿、新增源码和普通文件缺失仍保留 `ENOENT`。回归测试已加入 `archive-source.test.mjs`，并在隔离主机 183 上以 `node --test studio/scripts/page-symbols/tests/archive-source.test.mjs` 执行 **14/14** 通过；182 离线不影响该结果。

首页最终验收证据：

- `ui/scripts/verify-home-overview-menu.mjs` 从磁盘读取真实 7 文件源码包，经 `compileSourcePackageWithNpm` 生成图元，再将真实 `componentProps` 写入 SCREEN，通过 `/iot/scada-asset/pages/home_overview` 加载固定修订；不是灰块、截图或宿主组件假图元。
- 隔离验收机 `192.168.31.183` 的 `/opt/water-treatment-home-20261115` 上浏览器退出 0，16/16 通过，`pageerror` 与 `console.error` 均为空。证据 [checks.json](../../../../ui/artifacts/home-overview-menu/checks.json) 和 [superadmin-home.png](../../../../ui/artifacts/home-overview-menu/superadmin-home.png) 已同步回仓库。
- 角色菜单测试 `MenuRoleGrantPersistenceTest.kt` 的本地与远端 SHA-256 同为 `4ae83b7f7165316972b9bf545f7a7f10f2fa4230aa87e08bb9f0a3f6a1a884f6`；UTF-8 locale 下 1/1 通过。日志 `/tmp/menu-grant-home-20261115.log` SHA-256 为 `4904ae24c48fd2eb84cc347ba6708857d9dcff7c8e8dee6ccaf7f8f0fae0d4ec`。
- 非 UTF-8 构建环境运行该测试需设置 `LANG=C.utf8`、`LC_ALL=C.utf8`、`JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8\ -Dsun.jnu.encoding=UTF-8`；否则中文测试方法生成的 class 路径可能变成问号并报文件不存在。

### 当前状态（2026-11-14，优先于下方历史阶段记录）

**仍未完成全量迁移，未部署、未导入生产。** 当前原始405入口中 **254可编译、151明确阻塞**；统一包925资产（255图元/255图纸/415 API）已通过真实Controller及物理SQLite关闭重开后逐项比较、幂等和跨租户检查，其中24个图元代码有绑定最终资产哈希的浏览器证据（12组）。本轮新把 `ui/src/pages/user/profile.vue` 及其 CLI 模板同源页编译入包（19 文件、24 个锁定 npm 模块、5 个登记接口），正样本浏览器 10/10、两个负样本按设计失败。RuntimeCrud 已用真实多文件源码包、精确 npm 依赖锁和运行产物证明能力，资产 SHA256 为 `cdeb272c87fa9b35ba2cd429b2a15b17d7c35fa209be2713fd12c66b9c0a44c7`；最新不可变包位于 `/opt/page-symbol-assets-20261113/output/import-bundle-final-255-v2.json`，SHA256 为 `705baf1e05601152ff8d214e3ce43455a802f18b6551a135278257c50022169e`；上一版 918 资产包（`bb60c616…`）保留为历史基线，未删除。图元资产及接口库已按全局共享保存，菜单仍由角色授权；这不放开业务接口执行权限。原始405入口/796源码文件归档保留；原264份完整适配包已全部编译：228成功、36具名阻塞（另141项尚有静态阻塞）。本批最多65文件、总源码最大541305字节；编译成功不等于运行验收。14项SCSS阻塞已用锁定Sass另批适配，13项成功、1项暴露原模块顶层await；另补workspace源码解析与ECharts原首页各1项，原批报告保留。405入口中194项有必填运行输入；函数props、插槽、暴露方法、宿主路由/私有状态、AgGrid动态表达式及剩余HTTP调用仍需适配。

- 当前前后端源码上限统一为 **128文件 / 单文件128KiB / 总768KiB**；编译HTML与npm依赖图各3MiB，持久化总资产仍4MiB。旧32文件/512KiB/2MiB是初版实现值。128文件与768KiB精确UTF-8边界、超限拒绝且不改变已有资产/租户修订的SQLite测试 **2/2通过**，日志 `/tmp/symbol-source768-boundary-fixed-20261114.log`。
- 完整Avue3.9.5/ElementPlus2.14.8/icons2.3.2/CSS生产产物2,773,709字节，95/539/293导出逐项对照、CRUD真实编辑保存、离线零请求与移除安装负样本通过（浏览器4/4）。新版3MiB compact用例保留原源码/许可证/全部工厂，懒加载、失败拒存、输入、保存重开与断网通过。外部XLSX/html2canvas功能未据此宣称验收。
- 新增节点 `config.componentProps` 编辑入口，沿用更新、撤销重做与图纸文件保存/重开；属性面板浏览器 **6/6**、目标类型检查通过，断开update的负样本准确失败。工坊独立JSON预览输入用真实Modbus组件 **4/4**，预览值不烘焙到正式源码包。证据 `/tmp/source-native-evidence-20261114/source-component-{props,inputs}/`。
- 修复包装组件输入丢失与生产SFC擦除必填标记；正常输入更新保留实例，删除可选字段恢复默认，删除必填字段显示缺项提示并卸载子组件、补齐后恢复。声明emits携原参数与nodeId走既有CHANGE事件。最新编译/npm/HTML模型 **63/63**、实际DrawingCanvas运行浏览器 **6/6**（DOM路径，非新增原生像素证据）；props、events、replace与required防护负样本均准确失败。日志 `/tmp/symbol-component-required-20261114.log`，证据 `/tmp/source-native-evidence-20261114/source-component-runtime/`。
- 宿主鉴权桥已完成真实租户切换浏览器 **6/6**：真实 `TenantSelect`、会话、权限、Axios 与 `HtmlLiveLayer` 联动，首帧快照和接口请求携带登录租户，切租户后 revision 递增、iframe 重建，新请求携带 `visit-tenant-id`；普通用户不渲染选择器且不请求租户列表。浏览器版本 `151.0.7922.34`，零页面异常、零外部请求。iframe 仅暴露 `snapshot` 与 `setVisitTenantId`，不暴露 token、refresh token、Storage 或父页面 DOM；桥严格校验来源、request ID、并发、超时和取消，租户变化时销毁重建，父窗口再次校验 `super_admin`，并保持 `sandbox="allow-scripts"` 的不透明源。证据为 [proof-report.json](../../../../ui/artifacts/host-auth-canvas/proof-report.json)（SHA256 `29fdbc515d0fef51785660d9356a93036c9855c61063fcd29c24875218674846`）、[super-admin.png](../../../../ui/artifacts/host-auth-canvas/super-admin.png)、[ordinary-user.png](../../../../ui/artifacts/host-auth-canvas/ordinary-user.png)。
- 同步全部当前平台包与宿主后，完整 `npm run build`（宿主及pages两份vue-tsc + Vite生产构建）退出0，日志 `/tmp/symbol-coherent-build-20261114.log`；源码预览/属性/运行三份目标类型检查退出0，日志 `/tmp/symbol-component-final-types-20261114.log`。同期 `npm test` 127/127、`test:catalog` 18/18通过（`/tmp/symbol-coherent-tests-20261114.log`）。此证据绑定当时稳定核心；后续路由/导出桥修改需再增量复验。
- 该浏览器实际编译图元与带独立对象参数的图纸（2资产）进一步通过真实Controller→SQLite→关闭连接池重开→完整内容比较→重复导入→跨租户共享/隔离，日志 `/tmp/symbol-component-db-20261114.log`。另有旧编译器生成的485资产（39图元/39图纸/407 API）往返通过，`/tmp/symbol-artifact-485-20261114.log`；DataBridge原界面4/4使已有原页面证据增为6个。新编译器批量产物必须重新绑定hash和浏览器证据，不能继承旧产物的通过标记。

- 新增显式 `scada.exportFile(blob,name,mime?)`，保留旧接口下载票据语义。真实图纸save函数生成JSON和二进制文件下载字节/MIME/中文名、16MiB边界、4份/32MiB并发、身份/运行态/卸载取消与URL回收浏览器 **7/7**；错误字节与不回收额度负样本准确失败，旧下载上传 **18/18**回归通过。主流程合并后桥/编译/npm/HTML模型 **69/69**，日志 `/tmp/symbol-export-integrated-model-20261114.log`。源码中的旧自主导出调用点仍须明确适配，不能仅有桥就计全量接通。
- 只读宿主路由桥 **7/7**：真实web-history Router、原字典data页params驱动HTTP，query/hash同实例响应、name/path换叶但同iframe、双图元状态隔离、拒绝导航、无效route只关闭相关页、卸载无外网/异常。断snapshot负样本准确失败，目标类型通过，证据 `/tmp/source-native-evidence-20261114/source-route/`。仅URL字段，不是完整路由导航/守卫能力。
- 源码图元路由桥扩展到真实导航与守卫，浏览器 **13/13**：覆盖图元内 `RouterLink`、字符串与命名路由、query/hash update 守卫同实例响应、leave 守卫隔离、`false`/Promise 拒绝/异常阻止提交、无效查询预检、payload 去除 meta/认证/组件/守卫、等待期间替换文档及卸载整层取消宿主导航。最后一项先确认宿主 `pending` 与 leave 守卫已进入，再卸载 watcher 图元整层，断言状态变为 `rejected`、URL 不变、无页面异常和外网请求；旧夹具在导航发起后立即同时卸载导致断言时序错误，已拆成独立动作修正。目标 `vue-tsc`、Prettier、ESLint 均退出 0；`SOURCE_ROUTE_NEGATIVE=1` 在首项明确失败（退出 1），证明回归非恒绿。证据 `/opt/source-route-20261114/ui/artifacts/source-route/checks.json`（完成 13/13）与 `source-route-negative/checks.json`（预期失败）。
- 上述route/export稳定改动已由主流程合入隔离快照，宿主与pages两份vue-tsc及生产Vite build通过，日志 `/tmp/symbol-route-export-integration-build-20261114.log`。该快照尚不含开发中的npm显式peer版本统一、RuntimeCrud源码桥与ECharts子路径runtime。

- npm正式解析器现在把声明的精确版本作为esm.sh依赖覆盖传给整包入口；锁同时记录请求URL、响应URL及原始/转换哈希。RuntimeCrud完整产物依赖闭包只出现ElementPlus **2.14.6**、icons **2.3.1**，不再漂到旧验证样本的2.14.8/2.3.2。早先批次保留真实npmLock，不追认其使用新解析器。
- ECharts根入口与5个官方子路径共享单个宿主运行时，保留原 `use()` 安装逻辑。生产浏览器 **4/4**（原IoT首页图表函数+fixture统计数据，五个图表区域像素、resize/dispose、共享实例与单脚本请求），缺renderer负样本准确失败；目标类型和构建通过。证据 `/tmp/source-native-evidence-20261114/source-echarts/`。不是完整IoT业务首页已验收。
- 主流程独立合并npm精确peer与ECharts之后，桥/编译/npm/HTML模型 **73/73**，完整宿主两份vue-tsc及Vite生产构建退出0。日志 `/tmp/symbol-echarts-peer-integrated-model-20261114.log`、`/tmp/symbol-echarts-peer-integration-build-20261114.log`。
- 原字典data路由页面重新编译并先保存产物，浏览器从保存的catalog读取后 **7/7**。`custom_source_b592e6fd193e84fa35d0`产物SHA256 `439abb5f5938dc02928ca45cad1705e563e52dfd2438ffcc47a7fe4182cc359b`，20资产包（图元/图纸各1+引用API18）SHA256 `ae1c770d92591979bccf37f9ee2bce05a1489fc007c5017ca9b41fb0f9cf104d`；同包通过真实Controller/SQLite物理重开/完整比较/幂等/租户边界。日志 `/tmp/symbol-route-artifact-proof-20261114.log`、`/tmp/symbol-route-artifact-db-20261114.log`，证据 `/tmp/source-native-evidence-20261114/source-route/`。

- 主流程在最新npm/ECharts集成快照上，使用保存的新导航与地区产物完成原生画布 **6/6**：父canvas绘制、真实输入、旋转缩放、状态保留、静止调度、Teleport回退及卸载。证明记录包含导航/地区产物hash，完整结束标记与零外网请求；日志 `/tmp/symbol-native-hash-proof-20261114.log`，证据 `/tmp/source-native-evidence-20261114/source-native/checks.json`。

- 统一247原稿的首版908资产包因RuntimeCrud宽1180超过普通图元1024上限被后端拒绝（`/tmp/symbol-final-247-artifact-db-20261114.log`）。已修为1024并补生产者及聚合端真实symbol/scene/API校验，RuntimeCrud浏览器重验 **6/6**，原HTML与源码不变。搜索/分页/增删改/权限/晚响应/卸载走真实输入与5个登记接口；设备 空间是明确标注的fixture资源，不能当作生产资源配置。
- 当前不可变产物 `/opt/page-symbol-assets-20261113/output/import-bundle-final-255-v2.json`，SHA256 `705baf1e05601152ff8d214e3ce43455a802f18b6551a135278257c50022169e`，**925资产（255图元/255图纸/415 API）真实Controller→SQLite→关闭重开→逐项完整比较→幂等→全局图元共享/业务租户隔离通过**。配置 SHA256 `8f8b56b0c4fe3b216f77a7ff35396e49571ad7a05cc7c00e837c23a4fd742019`。定向后端测试 1/1 通过、退出0、耗时151828ms，结果为 `SOURCE_ARTIFACT_IMPORT assets=925 symbols=255 reopened=true shared=true idempotent=true`（日志 `/tmp/symbol-final-255-db-20261114.log`）。编译源码 254、静态阻塞 151；浏览器证据代码 24 个（12 组）。新增 Profile 页证据：产物 canonical SHA256 `f73d4fba6654514e4c3c1770da0c3398ec3b81b6f3d4729d7e6da53c01a626ac`，`proof-report.json` SHA256 `d456a4ee5408823bd41966c4e6a00c74aa58fa0084b66e80c397ed83d6d66bb5`，负样本 `omit-visit-tenant` 与 `omit-resource-origins` 分别红在租户头与来源白名单两条。
- 上一版不可变产物（历史）`/opt/page-symbol-assets-20261113/output/import-bundle-final-252-v1.json`，SHA256 `bb60c616c5505ece3e25f15608f701ab404e1a1526d2a76df4d0244c4c4a85fa`，**918资产真实Controller→SQLite→关闭重开→逐项完整比较→幂等→全局图元共享/业务租户隔离通过**。配置 SHA256 `0622a3672541fd23abdd140f8b96c556e41aca3ece40c7ab70d3b5ccaed5d630`。定向后端测试 1/1 通过、退出0、耗时150215ms，结果为 `SOURCE_ARTIFACT_IMPORT assets=918 symbols=253 reopened=true shared=true idempotent=true`。
- 最新预处理：包内SCSS、内嵌图片与SVG保真转换已补；SCSS原DemoScreen浏览器 **4/4**，字号篡改负样本失败。聚合校验/partial proof/哈希错配等 **7项**通过。最新153项阻塞报告为 `/opt/page-symbol-assets-20261113/output/remaining-blockers-final-252-v1.json`，SHA256 `f43348e96f65061f83d4d4dd8d516c4aae2e8a71527facf2874e14dc6a8199`；历史副本 [remaining-blockers-final-247-v2.json](../../../scripts/page-symbols/evidence/remaining-blockers-final-247-v2.json) 保留。旧264批次保留其实际npmLock，不追认新peer解析器；412个接口声明入库不等于412个生产端点都已执行。

后续历史记录保留当时诊断与命令；数量、预算和完成状态以本节及最新实际报告为准。

264批的首个不可变阶段包 `final-adaptation/import-bundle-stage-0050.json`：已处理50项，45项新core编译成功、5项因AgGrid实际动态Function拒绝。阶段包含569资产（81图元/81图纸/407 API），其中36对图元/图纸继承历史，不是81项都已换新编译器；新dict/alert各4/4运行证据已重新绑定hash。包SHA256 `8e7d4f6aed25018de0837d9a61c255953a02aa71aa96b368b8d9b53cd01ca7d7`，经真实Controller/SQLite物理重开/内容比较/幂等与租户边界通过（`/tmp/symbol-stage0050-db-20261114.log`，退出0）。后续批次继续，最终需清理仍未重编的历史产物并重验导航，不沿用旧标记冒充统一产物。

推进工具：`studio/scripts/page-symbols/`（在 Studio 内为 `scripts/page-symbols/`）从真实 pages.ts、全部 Vue/TSX 和宿主页生成清单、原文源码包及迁移计划。首轮实测 405 入口、796 唯一源码文件、405 图纸计划、513 请求调用映射；其中 45 个规范化编译候选、360 个待宿主适配。**这些数字是盘点，不是已运行或已入库的迁移数量。** 源码仍在增加，最终验收必须重新生成清单。

并行实现中：npm 编译/工坊、全局图元后端及菜单、现有界面资产化。各单元证据由主流程统一复核；下文旧证据不能替代此次全量目标。

本轮新增验收（182 隔离目录，未部署生产）：

- 全局图元后端与新增 npm 声明、公共端口模型共同通过 `./studio/kotlin test -m iot-scada`：149 found / 148 successful / 1 PostgreSQL 跳过 / 0 failed，原始输出 `/tmp/symbol-priority-backend-fixed-20261113.log`。
- 独立菜单的真实 `collectMenuCatalog` 产出 `scada/symbols/index` 与权限 `scada:symbol:access`；角色拒绝、无租户读取、保存失败草稿、历史、回收恢复、身份切换晚响应和业务资产保留的浏览器检查 8/8。故意改回租户端点的负样本按预期失败。证据 `/tmp/global-symbol-ui-evidence-20261113/global-symbols/`，主流程继续做集成复验。
- 45 个无已知宿主适配阻塞的首批候选已编译 33 个，其余 12 个仍报明确诊断；这不是全量 405 个已迁移。生成的 66 项图元/图纸仅完成编译和模型校验；另有现有 CanvasNavigation 原码的 2 项资产通过真实 Canvas 点击、位置/缩放与卸载检查（3/3，负样本已验证）。真实入库往返正在由 `ScadaSourceArtifactImportTest` 验证。
- 513 处请求调用中，435 处可映射为 380 个去重后的宿主 API 声明；78 处仍需处理。声明校验不等于运行接通，必须继续验证接口资产保存、当前身份调用和页面交互。

2026-11-14 续跑状态（未完成）：

- 全局图元主流程复验 9/9（含启动检查），日志 `/tmp/symbol-global-integration-retry-20261113.log`；同一命令随后 npm 中间快照的一个旧负样本失败，不能把整条命令记为通过。编译器正在加入字面量动态导入、外部 SFC 块与官方 Vue JSX，最终实现和依赖锁仍需统一复验。
- 宿主接口增加 `transport: 'host'`、JSON `params/data` 与 `scada.invokeApi(code, variables)`。通过宿主注入的请求客户端继承当前身份和租户，外部接口仍走后端动作路径；声明改为按 `/iot/scada-asset/apis/{code}` 读取，避免每次请求下载整个源码图库。独立隔离浏览器 10/10、API/模板模型 95/95、桥生命周期与类型检查通过；主流程后端与整应用集成仍待最终复验。
- 自动导入、全局组件与具名源码依赖适配已覆盖 405 项总账。00:58 复核发现此前漏判宿主 HTTP 门面依赖，准确分类为 **173 项待编译、232 项明确阻塞**；其中 88 项依赖下载、上传、动态 URL 或客户端注入，不能把残留 import 当作已完成。地区列表/IP 查询页面以 19 文件源码包完成真实编译，业务交互验收仍待完成。合并包已实际生成 **450 项**（35 SYMBOL、35 SCREEN、380 API），位于隔离目录 `output/import-bundle.json`；仅导航 2 项具备浏览器证据，编译/声明校验不等于全量运行通过。
- 68 项基础资产已经过真实 Controller 写入隔离 SQLite 并重开；往返测试在图纸 `binding:null` 规范化比较处失败，已修正测试以使用既有导入契约，等待重跑。新 API 的 SQLite 保存重开测试已通过；JVM 网关拒绝 host 调用的测试曾因 Kotlin 推断非 Unit 返回而未被发现，已修复并等待复验。日志 `/tmp/symbol-artifact-host-import-20261114.log` **不是全绿证据**。
- headed Chrome 原型验证：父 `drawElementImage` 不绘制 opaque iframe 的内部内容；在 sandbox 内部原生绘制，再把 ImageBitmap 传给父 canvas 可行。产品接入、真实源码图元交互、弹层、位图回收及回退仍未验收，不得据原型宣称已实现全部原生绘制。
- 182 在 00:08 的负载达到 4827.41，随后多个独立 SSH 已建立连接却无输出；主流程有界只读 `date -u` 也超时退出 255。已停止追加远程安装/重编译，未修改或重启生产服务。当轮只做了静态核对；该切片的应用测试依赖构建机上的 SQLite/PG 与浏览器，仍需在构建机恢复后执行。

2026-11-14 01:00 后恢复进展（本轮仍进行中）：

- 最新多文件编译模型 **21/21**、目标 `vue-tsc` 通过；官方 Vue JSX 的最终生产浏览器检查待运行。`assert@2.1.0` 已加入宿主 npm 与 Studio peer，双锁均由真实包管理器生成；pnpm 同时将既有 Babel core snapshot 的 types 引用从 7.29.11 收敛到已存在的 7.29.14。
- native 生命周期 **2/2**、API/HTML 模型 **95/95**，source-native 与 host-symbol-api 两个目标类型检查通过；完整浏览器正负例尚未通过，不能以中间像素/输入断言代替整套结果。
- 450 项产物已复制至后端隔离目录。导入测试现在关闭原连接池后重开物理 SQLite，并补当前租户单条 API 的真实 GET 与跨租户 404；已同步实现。有界 JVM 命令仅输出 wrapper 启动信息后退出 255，**未产生编译/测试结果**，日志 `/tmp/symbol-artifact-host-resume-20261114.log`。
- 构建机 SSH 已恢复，但 I/O 压力波动明显。重构建按窗口串行，轻量验证低优先级有界执行；不重启服务、不触及生产库。当轮只做了编辑及静态核对。

2026-11-14 后续验收与新增下载切片（仍未完成全量迁移）：

- 多文件编译模型更新为 **24/24**（含官方生产 flags、合法 UnoCSS 转义选择器和实测 LIMIT 字节诊断），最新一次生产浏览器 **6/6** 与目标类型检查通过。真实地区页原源码的列表、IP 查询表单和卸载 **3/3** 通过，外部请求为 0；主流程检查了列表及表单截图。
- 数据库源码 native 产品路径 **6/6**：父 canvas 真实像素、输入/caret 与更新、旋转命中、DOM/native 切换保留状态、静止不持续复制位图、真实 Element Plus Teleport 同实例回退与卸载。清空父 canvas 的负样本明确失败。该结果来自下载扩展之前的独立快照，下载链变化后还需回归。
- 450 项资产（35 SYMBOL、35 SCREEN、380 API）经真实 Controller 导入、关闭连接池重开 SQLite、完整内容比较、重复导入及跨租户共享/隔离通过；单 API GET 的普通读取权限和跨租户 404 同时通过。证据 `/tmp/symbol-artifact-host-clean-20261114.log`，退出 0。
- 最终后端全量命令因构建机 I/O 压力在 300 秒超时，已按测试类补跑未完成部分，并补二进制声明测试。三个日志合并覆盖 28 个测试类，**159 项通过、0 失败，PostgresScadaAssetTest 未运行**；覆盖记录 `/tmp/symbol-backend-coverage-20261114.json`，补跑日志 `/tmp/symbol-backend-remaining-20261114.log`。不能把最初超时命令说成整条通过。
- 实际后端快照残留 `ui/node_modules` 与根链接使 Kotlin 递归扫描；已将它们保留移至 `/opt/symbol-backend-deps-20261114`，后端快照不再放前端依赖。独立 UI 集成快照为 `/opt/symbol-final-integration-20261114`，真正 `npm ci --ignore-scripts` 已通过，完整宿主构建仍在执行。
- 二进制接口契约、SQLite 重开和跨租户负例已通过后端验证；前端 Blob/保存票据链正在实现。下载源码转换静态增加 17 个 API（总397），452/513 调用可映射，全405分类暂为202待编译/203阻塞；这些新增数字**不是已运行/已入库资产数**。告警真实页还暴露响应式代理跨沙箱 DataCloneError，正在桥接边界修复；字典页超2MiB产物边界仍明确拒绝，没有删样式或截断代码。

2026-11-14 02:15 后集成进展（上传扩展前快照）：

- 主流程独立集成目录 `/opt/symbol-final-integration-20261114`：真实 `npm ci --ignore-scripts`、`npm run build`（两份 vue-tsc + Vite）、`npm test` **127/127**、`npm run test:catalog` **18/18** 全部退出 0；日志分别为 `/tmp/symbol-ui-install-20261114.log`、`/tmp/symbol-ui-integration-build-20261114.log`、`/tmp/symbol-ui-tests-20261114.log`、`/tmp/symbol-ui-catalog-20261114.log`。前两次构建失败来自集成快照同步不完整（常量/tsconfig/共享 runtime 文件），补齐快照后通过，不是删除或绕过检查。
- 最新编译器+复合图元模型由主流程独立复跑 **44/44**，日志 `/tmp/symbol-root-model-final-20261114.log`。新增仅超限时加载已有 Babel 的 AST 紧凑输出，不改作者源码、不删除注释/许可证、不放宽2MiB限制；真实岗位/字典页面浏览器仍待继续验收。
- 告警原页面权限流程 **4/4**，地区原页面 **3/3**，两者 browser 证据绑定当前产物 hash。上传/下载等新增能力不因页面静态分类增加就计为运行完成。
- 下载桥浏览器 **14/14**，含真实文件名和二进制字节、跨节点/跨身份拒绝、伪造Blob/超限/403/卸载取消；最新 native **6/6** 回归。证据 `/tmp/source-native-evidence-20261114/host-symbol-api/checks.json` 与 `source-native/checks.json`。16MiB限制在宿主收到完整Blob后执行，未实现流式传输；另造Blob/image导出仍不支持。
- 增量导入包 **469 项**（36 SYMBOL、36 SCREEN、397 API，含17下载接口）真实 Controller/SQLite物理重开/幂等/跨租户验证通过。SHA256 `b7b7602eb454d3cc85228023ee2f9213e4ae9c077ed49f39943b33a7f47f40d3`，日志 `/tmp/symbol-artifact-469-20261114.log`。数据库成功不代表397个业务端点均执行过。
- 下一切片为静态API的multipart上传：公开调用拟为 `scada.uploadApi(code, formData, variables)`，有序字段/File结构克隆后由当前宿主客户端重建FormData。动态上传URL/进度回调仍单列阻塞。Kotlin声明规则与SQLite持久化测试已补，最新前后端上传实现尚未最终集成验收。

2026-11-14 最新续跑证据：

- PostgreSQL16.15隔离实例上全局图元迁移/跨租户历史恢复/并发，以及SQLite资产存储共同 **41/41** 通过，日志 `/tmp/symbol-postgres-fixed-20261114.log`。发现并修复 `planBundle` 预览错误初始化租户状态；新增重复预览不写状态回归。PG测试夹具补齐既有迁移读取的字典表。临时实例已用pg_ctl停止，未安装系统服务、未访问生产数据。
- 上传扩展后完整宿主两份类型检查与Vite构建再次通过，日志 `/tmp/symbol-upload-integration-build-20261114.log`。
- multipart桥浏览器 **18/18**（包含JSON/下载回归）通过，有序字段反转负样本准确失败，证据 `/tmp/source-native-evidence-20261114/host-symbol-api/checks.json`、`host-upload-negative/checks.json`。该夹具HTTP客户端为fetch；真实ui-kit axios multipart boundary/业务403还将独立检查。
- 原岗位页面下载 **4/4**：权限/字典、确认框、中文查询参数、真实SpreadsheetML文件字节与名称、身份切换/卸载；compact产物1,733,162字节。原字典页面、API库编辑器与compact加载失败/离线浏览器仍继续验收。
- 全405静态分类更新为 **216待编译/189阻塞**；513处请求中459处可映射为407个API，54处阻塞。有限URL仅凭完整调用点证明生成固定标识，未知base/遗漏调用/函数逃逸负样本均拒绝。真实4处上传映射保留FormData字段顺序、字节和false/undefined语义。候选将按22批推进，计数仍不等于运行完成。

2026-11-14 02:40 后增量证据（完整迁移仍未完成）：

- 483 项资产（38 SYMBOL、38 SCREEN、407 API）通过真实 Controller 导入、关闭连接池后重开物理 SQLite、逐项内容比较、幂等与跨租户检查。产物 SHA256 `a8f6804b516aa1f7af4c8eca55ba1e26a401cad17463598822c6be43c471a946`；日志 `/tmp/symbol-artifact-483-fixed-20261114.log` 退出0。前一次误用 CLI `--tests` 只得到用法错误，没有执行测试；正式命令为 `--include-classes "*ScadaSourceArtifactImportTest"`。
- 原字典接收人页 **4/4**，加上导航/地区/告警/岗位共 **5 个原界面（10项图元/图纸资产）** 有绑定产物hash的浏览器证据；其余编译项不能计为运行通过。
- 真实 ui-kit axios 上传浏览器 **2/2**：multipart boundary、多值字段顺序、中文文件名/字节/MIME、Authorization与tenant/visit-tenant、查询参数和业务403拒绝。反转上传顺序、吞掉403两种实现篡改分别准确失败；证据 `/tmp/source-native-evidence-20261114/host-axios{,-negative-order,-negative-denied}/checks.json`。该测试补齐此前fetch夹具未覆盖的真实宿主客户端。
- API编辑器最初 **7/7** 与对应整应用类型/Vite构建通过（`/tmp/symbol-api-editor-integration-build-20261114.log`）。随后修复测试结果跨身份/跨表单晚回写，新增真实UI延迟响应场景后 **8/8**、目标类型检查通过；去掉上下文门控的负样本第7项明确失败。证据 `/tmp/source-native-evidence-20261114/api-library/checks.json` 与 `api-library-lifecycle-negative/checks.json`。编辑器保存端口是内存夹具，数据库证据来自上面的独立Controller测试。
- npm新增compact生产用例通过：失败chunk不允许保存、真实点击/输入、源码/许可证与完整性信息保留、保存重开、断网交互；旧6项与新compact项分轮执行，不声称同轮7项。证据 `/tmp/symbol-npm-locks/evidence/checks-compact.json`。
- 批量编译发现32文件上限挡住低字节量包：402份适配稿中24份仅文件数超32，3份超64，最大合规80份文件。前后端已统一为128文件，单文件128KiB、总源码512KiB、HTML2MiB、资产4MiB仍分别检查。前端128文件真实依赖链执行/129拒绝及UTF8字节边界 **13/13**；后端SQLite存储及npm契约 **43/43** 通过（`/tmp/symbol-files128-store-20261114.log`），含128文件物理重开、129文件拒绝不改变修订。已有字节超限包仍须另外解决。

当前继续点（2026-11-14，以实际产物为准，不重放旧断点）：

1. 原岗位/字典页及483项bundle已有新增证据；继续按405总账批量推进剩余适配/编译，不能停在示例。原始796文件归档保持不变，源码位置漂移必须显式重定位。
2. multipart上传已补前后端实现；后端协议4项+SQLite声明3项通过，前端18项与顺序负样本已汇总，真实axios补验2项也通过。已验证下载14项/native6项仍保留证据；动态uploadUrl/进度与自主生成Blob另列未支持。
3. PostgreSQL迁移/并发/全局图元验证已通过，临时实例已停止；不重启或重跑无变化测试。目录 `/opt/symbol-pg-validation-20261114` 只保留隔离证据，不触碰 `/opt/postgres/data` 或生产服务。
4. 最新稳定源码同步至 `/opt/symbol-final-integration-20261114`，只在有新更改时增量复验类型、相关模型、浏览器和宿主构建。最终bundle使用实际数量/hash更新 `/opt/feature-progress-backend-20261113/source-artifacts-snapshot.json` 后真实导入。
5. 本轮无生产部署/导入。全部角色、来源、接口实际执行和逐页面Canvas覆盖完成前，目标保持进行中。

需求来源：2026-11-13 用户要求先记录 feature。状态：**第一阶段源码包与工坊前端已实现，前端生产夹具、后端模块测试与隔离 HTTP 保存闭环已通过；原生 canvas 与页面迁移另行验收**。
负责人：画布 + 前端，资产持久化由后端配合。
行为规格：[code-in-database.feature](./code-in-database.feature)。本目录是此需求的唯一进度来源。

## 目标与范围

在图元工坊中存储最纯粹的组件，让每个组件都能独立预览、修改、保存和复用；组件运行产生的 DOM 通过 HTML-In-Canvas 由浏览器栅格化到 canvas 画布。逐步把当前代码中的大部分页面拆成可组合的组件资产，减少仓库中的重复页面实现、专用绘图代码与装配胶水。

源码真实存入数据库，不只保存宿主组件注册键，也不只保存截图或编译产物。组件代码仍然存在，但由工坊作为可编辑资产管理；减少多少仓库代码，必须以实际迁移和等价验收后的删除量为准。

- **多文件组件**：入口 `.vue`、子组件、`.ts` / `.js` / `.mjs`、CSS 与所需资源构成一个源码包，保留目录及相对引用；Vue SFC 的 TypeScript 属于目标能力。
- **纯组件边界**：以明确的输入、输出与局部状态表达组件行为。配置、翻译、主题、数据请求、权限和导航通过声明的宿主能力或适配器提供，不把整个应用壳复制进每个组件。
- **细粒度创作**：文件树、入口选择、组件级预览、参数与示例数据、错误定位、源码修改及持久化；子组件可单独预览，具备独立契约的子组件可提取成复用资产。
- **画布运行**：源码编译后挂载为有生命周期的真实组件，DOM 变化驱动 HTML-In-Canvas 重绘；保留交互与状态，不以一次性静态截图代替组件。
- **迁移复用**：逐个迁移现有页面及子组件，通过行为对照后移除已被资产替代的实现；宿主保留通用加载、编译、运行和能力注入基础设施。

## 已有基础与缺口（源码核对，非本 feature 验收）

| 现有入口                                                                                   | 当前能力                                           | 本需求要补的部分                                         |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------- |
| `packages/biz/scada-symbols/frontend/graphics/symbol-editor/vue-symbol-compiler.mjs`                 | 单文件 JS/CSS Vue SFC，只接受 Vue/ECharts 导入     | TS、多文件依赖、资源与声明依赖解析、文件级诊断           |
| `packages/biz/scada-symbols/frontend/graphics/symbol-editor/SymbolHtmlEditor.vue`                    | 单段源码编辑、预览、保存                           | 组件源码包编辑与子组件独立预览                           |
| `packages/biz/scada-widgets/frontend/graphics/symbol-components.mjs`                                 | 注册宿主构建期组件，资产保存组件键                 | 数据库源码资产的加载与版本管理，不能仅扩充注册表代替入库 |
| `packages/common/components/canvas-kernel/frontend/core/ComponentLayer.vue`                                | 可信构建期组件的原生绘制与 DOM 回退                | 数据库组件的执行边界和接入，需独立验证                   |
| `lib/biz/iot/iot-scada/src/main/kotlin/site/addzero/biz/iot/scada/ScadaAssetValidation.kt` | 校验单份 `html.vueSource` 与编译后的 `html.source` | 文件集、入口、依赖及版本的前后端一致校验                 |

现有资产受单条总字节边界约束；源码包、资源和编译产物的存储布局与体积策略需在实现设计中明确，不能默默截断源码。数据库具体表结构、编译部署位置和依赖打包方式尚未选定，本次不锁死技术实现。

## 与相关 feature 的边界

- [HTML-In-Canvas runtime](../html-in-canvas-runtime/README.md) 维护脚本、Vue、CSP 与执行边界；本 feature 维护组件源码入库及工坊创作闭环。入库不自动让作者代码成为可信宿主代码。
- [HTML-In-Canvas platform](../html-in-canvas-platform/README.md) 维护平台能力探测；只有原生 canvas 绘制证据才能算本需求的栅格化验收，DOM 回退需明确标识。
- [HTML-In-Canvas hittest](../html-in-canvas-hittest/README.md) 维护交互命中与事件仲裁。
- [一切皆图元](../everything-is-symbol/README.md) 维护图元组合、嵌套、状态作用域与图元弹窗；本 feature 提供其中可复用的源码组件资产。
- [已完成 ComponentLayer 切片](../../finished/html-in-canvas-component-layer/README.md) 仅证明既有构建期组件路径，不代表数据库源码接入已完成。

## 验收命令与交付证据

以下是验收入口。M、G、H 已实际执行；P 已通过当前 918 资产的 Controller 与 SQLite 物理重开闭环，但 PostgreSQL 只验证了隔离实例，不能写成生产库验收。命令列在这里不表示完整 feature 已通过。安装、测试、构建和浏览器验收统一在 182 TeamCity 构建机执行。

| 标记 | 工作目录       | 命令                                                                                     | 状态与职责                                                                                                                                      |
| ---- | -------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| M    | 消费仓库根     | `node --test studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/*.test.mjs` | 已实现：文件集、依赖、TS 编译、诊断；旧资产兼容由编辑器模型回归覆盖                                                                             |
| P    | 消费仓库根     | `./kotlin test -m iot-scada`                                                             | 当前 925资产 Controller/SQLite 完整往返、幂等、全局共享与跨租户边界已通过（上一版 918 资产包同口径通过）；PostgreSQL 隔离迁移通过，生产库未验证 |
| B    | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a node scripts/verify-code-in-database.mjs` | 工坊前端夹具；不能单独代替数据库、角色授权和 Canvas 绘制证据                                                                                    |
| R    | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser`      | 既有 ComponentLayer 回归命令，不能代替 B                                                                                                        |
| G    | 消费仓库 `ui/` | `npm run test:host-auth-canvas:types`                                                    | 宿主鉴权桥与真实租户选择夹具类型检查，已通过                                                                                                    |
| H    | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome npm run test:host-auth-canvas:browser`                | 真实租户切换、请求头、iframe 重建、权限门控与零异常；已通过 **6/6**                                                                             |

每个场景引用上述标记。交付记录必须包含基线提交、构建及浏览器环境、执行命令与原始结果。浏览器证据包含组件渲染态截图、canvas 区域采样、真实点击/输入、更新与卸载验证，并通过负样本证明断言会失败。普通 DOM 覆盖层可见不算 canvas 已绘制。

## 分阶段交付

1. 打通一个纯组件的多文件源码包：TS、子组件、CSS、保存、重开编辑、独立预览。
2. 打通数据库组件运行到 HTML-In-Canvas，验证状态更新、输入、几何变换与卸载。
3. 选取现有展示、表单、数据页面逐批迁移，明确宿主依赖并验证行为等价，再删除重复实现。

## 明确不做

用户已追加全量页面迁移和 npm 支持，当前工作必须推进这些目标。后端业务、鉴权或通用运行基础设施仍通过明确宿主能力接入；不通过取消作者隔离解决依赖问题。覆盖率由全量清单与逐项运行验收确定，不把盘点数量写成已迁移数量。

## 2026-11-13 第一阶段实现进度

以上原始需求保持不变。现已新增 `packages/biz/scada-symbols/frontend/graphics/symbol-source-package/`，实现版本 1 的 `entry/files/dependencies` 契约、UTF-8 限额、规范路径与依赖校验、包内相对导入，以及 Vue SFC + TS/JS/mjs + CSS 编译。`compileSourcePackage` 接受宿主注入的 TypeScript API 与固定 Vue runtime，产物继续使用既有 HTML 图元 iframe 协议；没有新增任意 npm 加载、eval 或更宽的 iframe 权限。

支持 `previewEntry` 单独编译包内子组件；生成代码使用静态模块函数工厂。新增测试实际执行生成脚本并用真实 Vue SSR 检查组件树与输入更新，同时覆盖非法路径/导入、重复文件、限额、循环和失败诊断。M 命令已实现，远端结果另行记录；当轮只做了语法检查，不以此宣称测试通过。

当前已完成下述工坊前端接线与内存保存重开夹具；后端源码包模块测试由主流程完成。真实 HTTP 保存重开、权限/版本冲突的完整应用链路与 canvas 原生绘制仍未完成。源码限额为 32 文件 / 单文件 128 KiB / 总 512 KiB，HTML 上限 2 MiB；接入持久化时须与后端现有限额取更严格边界。暂不支持资源文件、循环导入、CSS 外链、跨资产依赖和依赖外部类型文件的 Vue 宏；TS 只做语法转换，不声称语义类型检查通过。编译器本身的浏览器打包与执行已在下述生产夹具中验证。

### 工坊前端接线（同日，目标类型与生产浏览器验收通过）

`SymbolHtmlEditor` 已增加「多文件 Vue 组件」模式；旧 HTML/SVG/单文件 Vue 路径保留。多文件编辑器提供文件标签、新增/删除、入口选择、独立子组件预览、标签与数值样例输入；编译器与 TypeScript 按需加载。错误草稿保留上次成功 iframe，保存动作总是重新编译正式入口，失败不返回载荷。`symbol-draft` 与 HTML 模型将文件集存入 `content.html.sourcePackage`，编译 HTML 仍为 `content.html.source`，重开克隆文件集且保留端口与信号。

纯契约已下沉到 `packages/common/components/canvas-kernel/frontend/template/source-package.mjs`，工坊与内核共享唯一 JS 校验；未知键显式拒绝。实际后端总资产边界为 **4 MiB**，前端按源码包保存载荷的 JSON UTF-8 字节检查，不扩大服务器限额。

新增 `ui/scripts/verify-code-in-database.mjs`：构建生产模式的工坊夹具、启动静态预览，再用真实 Chrome 输入编辑源码，验证包保存载荷与重开、子组件预览、样例输入、CSS、失败保留预览与拒绝保存、卸载 iframe。证据输出在 `ui/artifacts/code-in-database/`。该夹具只作内存保存，不连接数据库；也不宣称原生 canvas 绘制已通过。

182 验收命令：

```bash
node --test studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/*.test.mjs studio/packages/biz/scada-symbols/tests/symbol-draft.test.mjs studio/packages/biz/scada-symbols/tests/symbol-html-model.test.mjs
cd ui
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit -p scripts/code-in-database/tsconfig.json
CHROME_EXECUTABLE=/path/to/chrome node scripts/verify-code-in-database.mjs
```

编译器初版远端执行曾由真实生成代码暴露 `.mjs` 仍残留 `export` 的失败；统一使用虚拟 `.ts` 转换后初版 7/7 通过。后续新增工坊与共享模型变更须以上述完整命令重新验证，不能沿用初版结果。

### 182 目标验收记录（2026-11-13）

验证位置：`/opt/feature-progress-20261113` 的当前工作树快照；未提交、未推送、未部署。浏览器运行容器 `mcr.microsoft.com/playwright:v1.62.0-noble`，Node 24.18.0，系统 Chrome 使用 `/browser/chrome-linux64/chrome`（宿主只读挂载的 Chrome）。

- `source-package.log`：源码包编译测试 7/7 通过。
- `source-ui-model.log`：组合模型/契约回归 29/29 通过。
- `code-in-database-browser.log`：先执行目标 `vue-tsc`，再构建生产 Vite 产物并运行浏览器验收，最终退出 0。
- `ui/artifacts/code-in-database/checks.json`：5/5 通过、`errors: []`；真实编辑、入口选择、保存重开、独立子组件与样例输入、非法路径/导入/语法、失败保留预览及拒绝保存、卸载均有断言。
- 截图：同一 artifacts 目录下 `rendered.png`、`failed-draft.png`、`unmounted.png`、`last.png`；失败时另存 `last-state.json`，不通过隐藏异常换绿。

浏览器负样本暴露过两处真实问题：Monaco 的 `insertText` 触发 HTML 自动补全产生多余 `>`，现采用与单文件验收一致的真实键盘粘贴；独立 CSS 编辑触发 `findDocumentColors`，旧 worker 分派错误，现补 CSS/scss/less 的专用 worker。修复后完整类型与生产浏览器命令重跑通过。

主流程同时报告后端 iot-scada 模块测试 135 成功、1 跳过、0 失败；这不代表真实 HTTP 保存重开或原生 canvas 已验收。当前浏览器保存为内存夹具，测试证明前端载荷和重开模型；真实数据库接口、租户与版本边界的完整应用链路仍需后续验收。

### 隔离真实 HTTP → SQLite → 重开闭环（2026-11-13，已通过）

新增 `ui/scripts/verify-code-in-database-http.mjs` 与 `ui/scripts/code-in-database-http/`，使用真实 `SymbolHtmlEditor`、真实后端登录/资产接口及物理 SQLite 文件，**没有内存存储 mock**。在 182 `/opt/feature-progress-20261113` 执行，结果 **3/3 通过、浏览器 errors=[]、退出 0**。

单命令（工作目录 `ui/`）：

```bash
CODE_PACKAGE_JAVA=/java/bin/java CODE_PACKAGE_BACKEND_JAR=/backend.jar CHROME_EXECUTABLE=/browser/chrome-linux64/chrome node scripts/verify-code-in-database-http.mjs
```

环境为 `mcr.microsoft.com/playwright:v1.62.0-noble`，JDK 25 与 Chrome 只读挂载；原始 JAR 来自另一隔离构建目录 `/opt/feature-progress-backend-20261113/build/tasks/_backend_executableJarJvm/backend-jvm-executable.jar`，只读挂载。普通 JAR 的 SQLite 低代码契约种子缺失会使 NoticeService 初始化失败；本脚本精确复用 `scripts/package-mac-dmg.sh` 的标准转换器（本次 12 个快照、86 行契约），仅向**临时 JAR 副本**加入标准 `R__win_lowcode_runtime_contract.sql` 资源。验收的是按现有单机打包步骤补齐资源的制品，原始 JAR 未修改。

每次自行分配随机回环端口和 JWT，新建临时 SQLite；prod 认证与权限验证开启，使用新库公开测试种子账号，禁用验证码、变量调度与 Studio 服务。不存在连接生产 API / DB 的配置入口。

覆盖证据：

1. 浏览器真实登录、编辑 `.vue` 与 `.ts`，通过真实 PUT 写入第 1 修订；只读 SQLite 查询断言源码包与编译 HTML 和 HTTP 返回内容相同。
2. 整页重载并重新登录，通过真实 GET 重开数据库中的文件集；继续编辑 TS 并 PUT 写入第 2 修订，SQLite 与预览均反映新版本。
3. 浏览器提交不存在的入口和旧修订，平台 HTTP 200 包络分别返回业务码 **400**（源码包入口必须是文件集内的 Vue SFC）与 **409**（资产已被其他成员修改）；SQLite 当前行保持不变，再 GET 仍返回第 2 版。

日志：`/opt/feature-progress-20261113/code-in-database-http.log`。详细证据：同目录 `ui/artifacts/code-in-database-http/` 下的 `checks.json`、`backend.log`、`standard-sqlite-seed.log`、`sqlite-first.json`、`sqlite-final.json`、`last-state.json`、`second-version.png`、`last.png`。`checks.json` 确认回环绑定、`backendStopped=true`、`temporaryDatabaseRemoved=true`。临时库与临时 JAR 已清理，未部署生产服务。

这补齐隔离环境的真实 HTTP 保存重开链路；不等于生产部署验收，也不证明原生 canvas 绘制或现有页面迁移已经完成。

## 接口库闭环量化与角色菜单授权验收（2026-11-14）

「接口在接口库里写好」有两个独立判据，此前只有前者有证据：**已登记**（bundle 里真有这个 API code）与**已执行**（浏览器里真的按该 method/path 发过请求）。新增 `studio/scripts/page-symbols/api-closure.mjs`（5 个单测）把两者分开统计，输入是 bundle、各切片的 `host-api-assets.json` 与浏览器证据 JSON，输出逐调用三态（未登记 / 已登记 / 已执行）与按源码文件的聚合。

当前 925 包实测（`/opt/page-symbol-assets-20261113/output/api-closure-255-v2.json`，SHA256 `b5b47d14a104b6fb52f4d927a1997474aa89d495e8c57e7a50f38706b1050259`）：

| 口径                             | 数值                                               |
| -------------------------------- | -------------------------------------------------- |
| 源码调用（跨切片按映射 id 去重） | 529                                                |
| 已登记进接口库                   | 476（89.9%）                                       |
| 未登记                           | 53                                                 |
| bundle 内 API 资产               | 415（407 被调用引用，8 未被任何调用引用）          |
| 浏览器证据覆盖的调用             | 15（5 份证据共 27 条真实请求，涉及 18 个源码文件） |

未登记的 53 条按原因分布：`dynamic-path-prefix` 32、`dynamic-request-options` 12、`finite-url-unproven-expression` 8、`request-option-requires-adapter:timeout` 4、`finite-url-missing-source-call` 2、`request-option-requires-adapter:mode` 2、`…:headers` 2、`…:signal` 1、`finite-url-open-function-boundary` 1。这就是接口库还缺的具体清单，不是「大致齐了」。

**结论必须按低的那一头说**：登记率 89.9%，但浏览器证据只命中了 15 条调用 —— 其余已登记接口是「资产存在、尚未被执行证明」，不能算已接通。

角色菜单授权侧补了真实持久化验收：`lib/system/user/src/test/kotlin/site/addzero/biz/system/user/menu/MenuRoleGrantPersistenceTest.kt` 走真实 SQLite + Jimmer + `MenuCatalogService.synchronize` + `SystemAuthenticationServiceImpl.findPermissionSnapshot`，断言同步不自动建授权、只授权租户 A 的角色时租户 B 看不到、授权租户 B 后两个租户看到同一个 `menu_id`（菜单行不按租户复制）、停用菜单后连超管也看不到、重同步不清授权。命令 `./kotlin test -m user --include-classes=site.addzero.biz.system.user.menu.MenuRoleGrantPersistenceTest` → 1/1 通过，日志 `/tmp/menu-grant-20261114.log`。

## 图元化页面第二、三批：「系统管理」七张表与邮件三张表（2026-12-03）

「code-in-database」在落地时最强的形状是：**一张菜单 → 一张 SCREEN 图纸 → 一颗图元 →
一套数据来源**。这条链上每一环都必须能从数据库里取到，源码里不许再有一份平行实现。

### 已交付的两批

| 批次 | 页面 | 图纸迁移 | 菜单迁移 |
| --- | --- | --- | --- |
| 第二批 | `post` / `role` / `dept` / `tenant` / `tenant-package` / `login-log` / `operate-log` | `V20261221_100000__system_page_canvas.sql` | `V20261222_100000__system_page_canvas_menu.sql` |
| 第三批 | `mail_account` / `mail_template` / `mail_log` | `V20261223_100000__mail_page_canvas.sql` | `V20261224_100000__mail_page_canvas_menu.sql` |

两批的形态完全一致，只有地址不同：

| 环 | 位置 | 形状 |
| --- | --- | --- |
| 数据来源 | `runtime_resource.definition` | `V20261220_100000__system_page_sources.sql` 登记；读走 `runtime-crud/<code>/page` |
| 图纸 | `iot_scada_page_release`（`tenant_id = 0`） | 1040×640 单节点 SCREEN，`symbol = page-crud-layout`，`config.source` 指向上面那一条 |
| 菜单 | `system_menu` | `component = 'scada/published/index'`，`path = /scada/<code>`，`permission = scada:page:<code>:view` |

`page-crud-layout` 是本仓唯一自带「查询栏 + 分页表格 + 表单」的骨架图元；
其布局子控件（表格列、搜索项、表单字段）由 `layoutWidgets.ts` 在运行时现造，
**不进 `nodes`** —— 所以一张图纸只有一个节点，`rowKey` / `treeParentKey` / `writePath`
从布局节点往下传。

### 写侧只有一条路径

| 页面 | 读 | 写 |
| --- | --- | --- |
| `post` / `role` / `dept` / `tenant` / `tenant-package` | `runtime-crud/<code>/page` | 已存在的业务端点（`option.writePath`） |
| `mail_account` / `mail_template` | 同上 | `/system/mail-{account,template}/{create,update,delete}` |
| `login-log` / `operate-log` / `mail_log` | 同上 | **无**（写权限点为空串 ⇒ `showCreate:false` + `actions:[]` + 无 `writePath`） |

让 `runtime-crud` 再实现一遍写就是第二条写路径 —— 这正是要避免的。
审计类页面天然只读，写权限点留空是它的真实状态，不是「还没做」。

### 菜单必须真的能打开

菜单行「存在」与「点开能看到图」是两件事，两个故障都不报错：

1. **`component` 挂成 `resource/index`**（旧的 `data/index`）→ 点开看到 avue 运行时 CRUD 页，不是画布。
2. **路径末段没有对应快照** → 点开是 404，而菜单本身看起来完全正常。

两条迁移各带断言兜这两条；`V20261224`（第三批）在真实库上第一次就抓到了第 2 条
（PG 的 `split_part(path,'/',2)` 与 SQLite 的 `substr(path, …)` 都因为 `path` 带前导
斜杠而切错段）。细节与教训见
[`docs/features/ts-backend-migration/migration-ledger.md`](../../../../docs/features/ts-backend-migration/migration-ledger.md)
第六十八轮。

### 仍然需要手搓的部分

`runtime-crud` 页本身（avue 那套）与画布页是**两条渲染路径**，一条菜单只能选一条。
所以当前状态是「两条都留」：画布页逐条验收通过后才删 avue 入口。
第三批的三条画布菜单与 avue 页刻意用不同路径（`/scada/mail-account-page` vs
`/system/mail-account`），谁都不会把谁盖掉。

### 画布起来了，也不等于数据在

菜单对了、快照在、画布也画出来了，表格仍可能是空的，而且**三个缺陷全都不报错**。
十张画布页在 2026-12-03 一起中招，成因都在 `page-crud-layout` 与宿主之间：

| 缺陷 | 症状 | 判据 |
| --- | --- | --- |
| 登记声明是异步到的，`resolvePageSource()` 在到货前 `throw` | 整屏空白（错误从 `QueryBar` 的 `setup` 冒出去，Vue 连兄弟节点一起卸载） | 未到货时回落**空来源**，不许抛 |
| 布局读 `data[nodeId + '::table']`（旧形状） | 画布正常，表格 0 行、列全空、「共 0 条」 | 必须读 `data.children[part]`（与 `page-split-layout` 同一形状） |
| 请求不带 `child` | 查询 / 翻页 / 刷新点了没反应 | 宿主 `layoutChildRequest()` 要求 `part` **和** `child` 同时存在才改写请求 |

三处的共同点与前文「菜单必须真的能打开」一样：**失败是静默的**。所以验收口径里
必须包含一条「打开页面看表格有没有行」，只看 HTTP 200 与 `nodes[0].symbol` 会全绿。
新增判据在撤掉修复后会立刻变红（`layout-widgets.test.mjs` 4 条、`page-table-columns.test.mjs` 2 条）。

### 画布起来了，行数也对，也不等于看到的是同一批行

上一条说的是「表格空着」。这一条更隐蔽：**表格有行，但行不对**。

登记里的 `option.base`（典型是 `{"deleted": 0}`）是「这一页只谈哪些行」的静态声明。
Avue 这条渲染路径一直消费它（`runtime-crud/frontend/controller.mjs` 的 `select()`：
`state.base = cleanFilter(metadata.option.base)`，随后**每次查询都带上**、新建时并进提交体）。
画布这条路此前把它整条丢掉：

| 场景 | Avue 页 | 画布页（改前） |
| --- | --- | --- |
| 列表 | 只见 `deleted = 0` | **连已删的也列出来** |
| 删除后 | 逻辑删，行从列表消失 | 行标成 `deleted = 1` 还赖在列表里 |
| 新建 | 提交体带 `deleted: 0` | 靠库默认值；无默认值时 409 |

39 张表有 `deleted` 列，其中 20 张是「`NOT NULL` 且无库默认值」——
任何一张做成画布页都会踩到，而两边都显示「成功」，没有报错可查。邮件三页
（`mail_account` / `mail_template` / `mail_log`）恰好都没有这一列，所以第三批验收看不见它；
下一批 IoT 页（`iot_alert_config` / `iot_push_recipient` / `iot_fault_alarm`）会全部踩到。

修法不是新语义，是把**已有**的登记声明接上，两处判据与 Avue 逐条对齐：

| 位置 | 行为 |
| --- | --- |
| `page-widgets.mjs` 的 `descriptorFromResourceOption()` | 登记 `option.base` 归一后进描述符（只收标量，只认普通对象） |
| `page-widgets.mjs` 的 `withMetaConfig()` | 节点手写优先：节点配了自己的 `base`（如同一张表另开一页看回收站）就不被登记覆盖 |
| `pageDataProvider.ts` 的 `fetchList()` | `declaredBase` 排在用户条件**之前**（`{...base, ...query}`），用户能覆盖 |
| `pageDataProvider.ts` 的 `saveAsset()` | 只有新建并进提交体，更新不带（同 Avue 的 `createBody()`） |

`fetchList()` 里有一处顺序是**硬要求**：`configOf(_nodeId)` 必须取在拼 `params` 之前。
`base` 与 `columns` 是同一份合并结果的两半，读节点原始配置只能拿到手写的那一半，
登记声明的 `deleted: 0` 会整条漏掉。

新增判据：`page-table-columns.test.mjs` 1 条（描述符）、`page-base-defaults.test.mjs` 3 条
（列表 / 新建与更新 / 没有 base 时不凭空造）。撤掉任一处的修复即变红。

**由此得到的验收口径**：画布页接手一张有软删除的表，必须对照 Avue 页数一遍行数——
「有行」不够，「是同一批行」才算。

### 「有行」要在浏览器里数，不在 HTTP 里数

前三批的验收都止于「接口 200 + `nodes[0].symbol` 对」。这一层挡不住本轮修的三处
静默失效，因为它们全都长成「接口 200、页面空白」。补上的浏览器判据
（`ui/scripts/verify-canvas-mail-pages.mjs`）对每张页做三件事：

| 判据 | 红了说明什么 |
| --- | --- |
| 表格渲染出的行数 **等于接口返回的行数** | 画布没把行交给表格，或两条路径读的不是同一批行 |
| 分页请求打到 `<source>/page` 且带 `pageNo` | 布局上抛被原地丢弃（`child` 缺失那类），或来源串错了 |
| 页面没有错误弹层、控制台无 `pageerror` | 抛错被吞进了别的分支 |

两条写法上的坑记在这里，因为它们各自都是一条**恒绿/恒红**的假判据：

* **不要断言出站 URL 里有 `child`。** `child` 是宿主内部协议
  （`layoutChildRequest()` 用它把布局节点改写成子控件 id），出站时已被消费掉。
  写成 URL 断言会恒红。
* **不要用 `pathname.includes('/runtime-crud/')` 抓请求。** Vite 连源码模块也走
  HTTP，`/@fs/…/runtime-crud/frontend/api.ts` 同样含这一段。必须
  `startsWith('/admin-api/runtime-crud/')`，否则每条模块加载都被当成取数，
  于是「都缺 child」—— 一个假红。

负样本 `CANVAS_MAIL_NEGATIVE=empty-page` 把分页回包的 `list` 清空：三条表格断言
必须红、其余六条必须仍绿。实测 3 红 / 6 绿，退出码 0 —— 证明这几条断言不是恒绿。

### 验证口径

| 项 | 命令 / 判据 |
| --- | --- |
| 图纸在真库可读 | `GET /admin-api/iot/scada-asset/pages/<code>` → 200 且 `nodes[0].symbol = page-crud-layout` |
| 数据来源可读 | `GET /admin-api/runtime-crud/<code>/page` → 200 且有行 |
| SQLite 全链 | `bun test tests/database/sqlite-bundle.test.ts`（26/26） |
| 迁移字节冻结 | `bun test tests/database/migration-checksums.test.ts`（10/10） |
| 画布页真的出数 | `cd ui && bun run verify:canvas-mail-pages`（9/9 + 负样本 3 红 6 绿） |

三批合计 10 张画布页（含既有 `home_overview`），都在 `tenant_id = 0` 的全局发布里，
菜单按 `scada:page:<code>:view` 授权；超管走 `*:*` 全量放行，不需要角色授权行。
