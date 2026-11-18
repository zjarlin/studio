# 一切皆图元：复合、嵌套、状态与弹窗

**负责人**：`@owner-canvas` 主责；资产保存与校验由后端配合。
**状态**：2026-11-14 `@partial`。原始 405 个界面入口中 254 可编译、151 明确阻塞，925 图元/图纸/API 资产已完成 SQLite 往返，其中 24 个图元代码有绑定最终资产哈希的浏览器证据；公开参数/状态/输出、显式实例升级、图元弹窗和完整页面替换仍未完成。图元资产全局共享并由菜单角色授权，运行态仍按用户和画布实例隔离。
**范围**：画好的选择集、组合或整张画面保存为可复用图元；图元递归组合；实例私有状态与显式共享状态；点击图元打开另一个已保存的表单图元，传参并接收提交/关闭事件。
**规格入口**：[symbols.feature](./symbols.feature)。这是 Gherkin 契约文档，尚未接入 Cucumber，不代表可执行测试。

> **路线说明（2026-11-14）**：仓库已删除 `code-studio` CLI（`init` 初始化项目、`add app/library`、`generate pipeline`，以及 admin-shell / application-host / deployment / desktop 模板）与 npm 发布流程；新宿主改为把本仓作为子模块接入后手工声明应用。工程不再通过「生成源码」落地，与本主题一致：系统目标是一切皆图元。**但图元自举尚未实现** —— 现有图元能力覆盖业务画面、表单与 HTML 组件资产，还不能用图元描述并生成系统自身的工程结构、菜单与宿主装配。

目标使用链路：**画好内容 → 保存复合图元 → 在其他画面放置多个实例 → 再组成新图元 → 点击实例 → 弹出已保存的表单图元 → 提交结果驱动调用方及共享状态的订阅者。**

## 当前能力与缺口

以下为源码核对，不是本功能的运行验收：

| 能力 | 当前入口与边界 | 本主题补齐的部分 |
| --- | --- | --- |
| 图元定义 | [SymbolDefinition](../../../packages/common/canvas-kernel/frontend/catalog/catalog.d.mts) 支持 parts、模板、HTML、SVG、图表、注册组件 | 保存完整子场景及其嵌套引用，保留绑定、事件和装饰 |
| 导出图元 | [exportSymbol](../../../packages/biz/scada-editor/frontend/graphics/useDrawingWorkspace.ts) 下载所选符号的 SVG | 将选择集或画面保存为可继续编辑、实例化的图元资产 |
| 运行状态 | [runtime-state](../../../packages/biz/scada-kernel/frontend/graphics/runtime-state.mjs) 提供画面实例级标量状态及显示条件 | 实例作用域、显式共享绑定、父子输入与输出契约 |
| 点击弹窗 | [ProjectDrawing](../../../packages/biz/scada-runtime/frontend/project-assets/ProjectDrawing.vue) 的 `SHOW_DIALOG` 调用消息框；[配置字段](../../../packages/biz/scada-editor/frontend/graphics/DialogActionFields.vue) 只有标题和正文 | 弹窗承载任意已保存图元，管理输入、返回事件和生命周期 |
| 可组合属性 | [浮动属性表单](../../finished/composable-properties-form/README.md) 已有颜色、动画等装饰能力 | 对复合实例复用这些能力，并增加弹窗呈现装饰；编辑器自身的属性表单不因此自动成为资产 |

HTML 图元现有 `peers` 数据快照也不等同于可写共享状态。HTML 光栅化解决呈现；嵌套解析、状态绑定、事件动作与现有业务表达式仍需运行时解释。

## 统一语义

| 概念 | 契约 |
| --- | --- |
| 图元定义 | 可保存的声明式资产；基础图形、HTML、组件、表单、复合场景共用实例化和能力组合入口 |
| 复合图元 | 保存子节点、基本形状、内部连接、局部坐标、公开端口、绑定、事件和装饰。子节点可引用其他复合图元，不转换为图片来代替结构 |
| 图元实例 | 引用定义版本，加上自身位置、参数和能力覆盖。运行身份由画面实例、祖先实例路径和本地实例标识区分，不能只用图元 code 或子节点 id |
| 版本与依赖 | 新复合引用固定资产版本；编辑定义产生新版本，已有实例显式升级。图元包包含传递依赖清单，导入时统一映射并校验，不静默追随最新版本 |
| 私有状态 | 每个运行实例独立创建；同定义的实例互不影响；卸载销毁。复制设计实例只复制配置与默认值，不复制运行草稿 |
| 输入与输出 | 输入按声明校验并按值传递，子图元不能修改调用方对象；输出是显式具名事件，携带校验后的 JSON 数据。交互值不写入图元定义 |
| 共享状态 | 首期共享范围是当前画面运行实例；通过公开状态接口显式映射，声明只读或读写。父子共用同一来源，不复制两份状态再互相 watch；同名私有字段不自动联动 |
| 表单草稿 | 表单可以将输入复制到自身草稿；提交前的修改不写回调用方。成功提交后才执行配置的输出映射；取消丢弃私有草稿。显式读写共享字段属于即时联动，取消不会隐式撤销已发布的共享修改 |
| 弹窗能力 | 图元的呈现装饰，不增加一套专用表单资产类型。图元既可内嵌，也可在页内浮动容器呈现；默认非模态，可组合属性入口仍可操作 |
| 事件边界 | 子节点原生点击不会自动执行所有祖先的动作；跨图元边界通过已声明输出转发，事件携带实例来源与本次调用标识 |

输入、状态接口、输出载荷均需类型与默认值声明。表单可声明 JSON 对象和列表；拒绝函数、DOM 节点、循环对象等运行时引用。未声明的字段、失配的绑定和非法写入应给出可定位错误。

兼容规则：现有文档省略作用域的 `SET_STATE` 和 `visibleWhen` 仍按画面级解析。新复合图元内部默认使用实例私有状态；保存旧内容为复合图元时，必须把外部画面状态依赖显式暴露为绑定接口，不能悄悄改成私有或依靠同名键串联。旧消息型 `SHOW_DIALOG` 继续可用，图元弹窗使用可区分的新动作契约，不能把旧消息字段重解释为资产引用。

## 落地顺序与模块边界

| 阶段 | 交付范围 | 对应场景 |
| --- | --- | --- |
| A：资产与组合 | 选择/全画面保存、局部坐标、内部连接、公开接口、版本引用、循环检测、导入导出、服务端校验 | C1、C2 |
| B：运行上下文 | 嵌套实例身份、私有状态、共享接口、输入输出、装饰组合、资源释放 | C3、C4 |
| C：图元弹窗 | 编辑器配置入口、目标选择、参数映射、打开与返回、并发实例及嵌套弹窗 | C5 |
| D：完整验收 | 浏览器贯通链路、存储往返、兼容与失败路径、原始证据 | C6 |

- `packages/common/canvas-kernel` 承担与行业无关的组合树、几何、实例上下文和呈现扩展；不得反向导入业务包或直接请求业务接口。
- `packages/biz/scada-ui` 承担组态文档适配、图库保存入口、属性/事件配置、数据绑定和动作编排；复用现有绘图命令、注册表及渲染通路。
- `lib/biz/iot/iot-scada` 承担资产保存、版本依赖、完整性和租户权限校验；沿用现有资产存储入口，不旁路创建第二套资产系统。
- 消费宿主负责装配、认证和运行环境；作者 HTML 保持既有沙箱边界，通过受控桥接读取获准数据与发出事件。

这几阶段共享文档契约，按依赖串行推进；不能先做一个孤立弹窗 UI 就标记“一切皆图元”完成。

## 验收命令与证据计划

安装、类型检查、构建和浏览器验收在 182 隔离工作目录运行。已取得的切片证据见下节；不将旧文档的计划命令视为已执行。

以下保留完整目标验收入口。M 已有静态模型测试，B 的完整链路仍待实现；目前两个独立浏览器切片不能替代完整 B：

| 标记 | 工作目录与计划命令 | 证明内容 |
| --- | --- | --- |
| M | 消费宿主根：`node --test studio/packages/biz/scada-kernel/frontend/graphics/composition/*.test.mjs studio/packages/biz/scada-editor/frontend/graphics/composition/*.test.mjs` | 组合/引用、实例状态、绑定、事件、装饰和生命周期纯逻辑；测试可通过公开入口覆盖内核 |
| B | 消费宿主 `ui/`：`CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a node scripts/verify-symbol-composition.mjs` | 真实编辑器选择保存、嵌套交互、属性浮窗与图元弹窗、提交联动、取消及模式切换 |
| P | Studio 根：`./kotlin test -m iot-scada` | 命令已存在，需新增复合资产的存储、引用版本、拒绝非法依赖、租户隔离及旧文档兼容用例 |

每个场景的注释映射到上述入口；实现时测试输出必须包含对应场景编号，避免旧测试通过而新场景未执行。规划中的 M/B 文件名是验收入口约定，不是已经实现的 API。

浏览器操作必须走真实 `click/fill/press`；只读探针可记录实例路径、状态快照、事件来源、订阅/定时器数和卸载结果。至少留下嵌套渲染、打开表单、提交后联动及关闭后清理的证据；像素检查采用 bbox 区域采样，并用空白/错误颜色负样本证明断言会失败。状态隔离和事件路由也需负样本，例如故意复用私有状态仓库、把返回事件送错调用方时，对应断言必须失败。

归档时记录宿主与 Studio 基线、未提交差异标识、环境、实际命令和原始输出；M/B/P 均满足场景要求后才能标记完成。服务端测试若受环境阻塞，单独保留待验收状态，浏览器序列化通过不能代替持久化验收。

## 明确不做

- 不把 DOM 光栅化当作删除绑定、事件或业务脚本解释器的依据。
- 不在本主题新增自动循环动画引擎、通用表单设计器或全新脚本语言；消费已注册控件及现有动画能力。
- 不引入跨浏览器、跨用户、跨画面或跨租户的全局共享运行状态、实时协同和数据库草稿持久化。这里限制的是运行态；图元定义与接口库资产本身按全局共享保存，菜单可见性由角色授权决定。
- 不承诺无界递归；组合深度、展开节点和同时打开弹窗需受可配置预算约束，并能定位超限来源。
- 不将编辑器属性表单冒充为用户制作的表单图元，也不把静态 SVG/PNG 导出当作结构化图元保存。


## 2026-11-13 静态组合切片与验收边界

基线：宿主 `04c4f4a` / Studio `90fb843d` 加本轮未提交实现。182 前端隔离目录 `/opt/feature-progress-20261113`，后端 `/opt/feature-progress-backend-20261113`。后段 Docker 被外部停用并 mask；浏览器使用机器已有 Chrome 及主机 Node，不重启服务。

已实现：

- 真实编辑器的保存所选/整个画面入口；向导可复选对象，转换局部坐标并保存完整依赖快照。调用既有资产 API，失败保留草稿，成功刷新目录；原画面不改变。
- 新复合实例 `symbolSnapshot` 固定完整定义，复制与撤销保留快照。旧节点没有快照时维持原语义；已固定实例的连线、属性和 SVG 导出也使用快照。
- 真实 DrawingCanvas 复用嵌套 Leafer Group，HTML 继续 `sandbox="allow-scripts"`；组件/HTML 层继承父级平移、旋转、等比缩放。实例子 ID 隔离，删除与模式切换回收挂载内容。
- 服务端核验 custom_ 依赖的同租户当前/历史资产 id、revision 与内容，拒绝伪造、跨租户、循环包含、未知字段和超限；SQLite 保存后重开可保留固定历史版本。
- 外部连线和暂未接入的绑定、事件、状态等必须逐项明确移除；控制逻辑节点不允许作为静态组合保存。此限制是未完成项，不替代公开接口映射要求。

已执行证据（均非生产部署）：

| 范围 | 结果与原始输出 |
| --- | --- |
| 模型与渲染几何 | 续跑 15 项通过，构建机 `nice -n 19 npm run test:symbol-composition:model`，调用端原始输出 `/tmp/composition-model-resume-20261113.log`；覆盖局部坐标、依赖确认、固定版本、递归/重复分支、JSON和展开预算、FBD 拒绝及损坏子场景局部占位 |
| 作者入口浏览器 | 续跑 5 项通过，调用端 `/tmp/composition-browser-resume-20261113.log`；真实保存向导 + 工作区，HTTP 是隔离 fixture；不证明真实 HTTP 存储贯通 |
| 实际画布浏览器 | 续跑 8 项通过，同上日志，含新增坏依赖局部占位与修复；bbox 像素、错误颜色/区域负样本、固定外观、父变换、真实点击拖动、卸载；headless Chrome 不证明原生 HTML-in-canvas 平台路径 |
| 服务端 | 调用端 `/tmp/composition-backend-resume-fixed-20261113.log`：143 found / 142 successful / 1 PostgreSQL 环境跳过 / 0 failed；含复合结构、真实 SQLite 历史快照与租户隔离，以及版本身份与 FBD 拒绝修正 |
| 全组件定向类型 | `npm run test:symbol-composition:types` 续跑通过，调用端 `/tmp/composition-types-resume-20261113.log`；正式配置覆盖 IndustrialLibrary/ProjectDrawing/DrawingCanvas 和两个浏览器夹具，shallowRef 修复了 TS2589 |

截图与机器结果：宿主 `ui/artifacts/symbol-composition-{authoring,renderer}/`；人工已核对 `failure-preserved.png`、`fixed-nested.png`、`transformed.png`。本轮模型、正式类型及两个浏览器切片已分别复验通过，新增 missing-dependency.png 已人工核对（调用端副本 `/tmp/composition-evidence-resume-20261113/`）。既有场景回归、全应用类型检查、ESLint 和生产构建也已通过，详见下表；这只证明当前静态切片，不代表完整 C1–C6 或生产部署验收。

统一入口：宿主 `ui/` 中 `CHROME_EXECUTABLE=/path/to/chrome npm run verify:symbol-composition`；它包含模型、实际组件类型与两个浏览器切片。后端仍用既有 `./studio/kotlin test -m iot-scada`。测试截图仅在 artifacts 目录，不提交构建产物。

仍未完成：公开参数/状态/输出映射、显式实例升级、同 code 多版本同层组合、进入组合编辑路径、导出导入重映射与动作依赖闭包、私有/共享运行状态、图元弹窗、完整真实 HTTP 浏览器持久化链路及部署验收。公共端口已补下述切片验证；C1–C6 原场景不删减、不整体标绿。

公共端口续跑（2026-11-13，182 隔离环境）：`composition.portMappings` 从子端口导出名称、位置、方向及介质，保存向导可显式暴露接口并消解对应外部连线依赖。模型 18/18、定向类型检查通过；作者浏览器 9/9 覆盖重名拒绝、失败草稿保留、全局图元保存、真实画布连接、旋转/缩放和重开。修复关闭向导后切换图纸仍计算已删除选择导致的异常，图元回写只替换 SYMBOL。日志 `/tmp/symbol-priority-composition-20261113.log`（模型）、`/tmp/symbol-priority-composition-fixed-20261113.log`（类型及浏览器）。后端 149 found / 148 successful / 1 PostgreSQL skip / 0 failed，日志 `/tmp/symbol-priority-backend-fixed-20261113.log`；包含公共映射结构及 SQLite 保存重开。此轮浏览器保存仍为 HTTP fixture，不代替真实存储链路或原生绘制验收。

本次续跑补齐的修正：

- 缺失定义、未注册组件、包含环、深度/展开超限显示局部占位与实例路径，正常兄弟继续渲染。空节点、空定义、坏连线和重复对象 ID 也进入局部失败路径，不再抛错阻断整张画面；保存校验仍严格拒绝这些数据。
- 前后端一致拒绝将 FBD 控制节点保存为静态组合；此限制不能靠“确认移除”绕过。
- 历史快照查询用正 Long 资产键并排除 NULL content_snapshot，避免 PostgreSQL bigint 与字符串参数不兼容；SQLite 用例验证非法身份拒绝，PostgreSQL 环境本轮仍缺失。
- 正式夹具用 shallowRef 保存 DrawingCommand 数组，解决 TS2589。当前组合源码中的 ScadaPageStore 参数数组仅补充 arrayOf<Any>，解决混合 Long/String 的 Kotlin 类型推断错误，业务行为未改。

续跑的宿主回归（182，同一隔离目录；调用端日志保留在本机 `/tmp`）：

| 命令 | 结果 | 原始输出 |
| --- | --- | --- |
| `npm test` | 127/127 | `/tmp/composition-host-regression-20261113.log` |
| `npm run test:catalog` | 18/18 | 同上 |
| `npm run build`（含全应用与页面类型检查） | 成功，Vite 打包 3m 11s | 同上 |
| `node --test`，图元目录、源码包、草稿/HTML 模型、装饰、组件、运动、画面预览与内容的 9 个测试文件 | 66/66 | `/tmp/composition-graphics-regression-20261113.log` |
| `npm run lint` | 成功，0 warnings | 同上 |

环境说明：本轮确认中断前同步成功，更新了前端源码和完整 iot-scada 模块后再验证。182 在 22:30 回报平均负载 1789.86，Docker 开机启用状态已由外部变为 enabled；本会话未改动服务，也未据此宣称迁移结束。随后只读检查发现可运行任务约 5、可用内存约 80 GB、最近内存和 I/O 压力为零，才恢复低优先级串行测试与构建。作者入口仍使用 HTTP fixture，headless 画布检查不证明原生 HTML-in-canvas 平台路径；PostgreSQL、真实 HTTP 存储闭环及生产部署均不计入本轮通过范围。

## 2026-11-14 源码图元路由桥增量

真实 web-history 宿主中的源码图元路由桥已完成浏览器 **13/13**。测试通过保存的源码包和登记 API 资产，在真实 `DrawingCanvas` 中挂载原字典 data 页及 watcher 图元，覆盖 `RouterLink`、字符串/命名路由、query/hash 的 update 守卫、跨路由 leave 守卫、拒绝与异常阻断、无效查询预检、敏感路由载荷裁剪，以及守卫等待期间替换文档或卸载整层后的导航取消。

卸载用例必须先观察到宿主 `pending` 与 leave 守卫已进入，再分别替换或卸载 watcher 图元；最终断言宿主状态为 `rejected`、URL 保持、iframe 清理、页面无异常且没有外网请求。目标 `vue-tsc`、Prettier 与 ESLint 通过；`SOURCE_ROUTE_NEGATIVE=1` 在首个快照断言明确失败（退出 1），证明断言没有被掩盖为恒绿。正向和负向原始结果位于 `/opt/source-route-20261114/ui/artifacts/source-route/checks.json` 与 `source-route-negative/checks.json`。

这证明源码图元的导航、守卫和卸载桥切片，不表示 C1–C6 的完整状态映射、弹窗、持久化或全部现有页面迁移已经完成。

## 2026-11-14 全局资产与宿主鉴权桥

多文件和 npm 图元已以 RuntimeCrud 真实链路验证：源码包、锁定依赖、编译产物和运行交互均保留，资产 SHA256 为 `cdeb272c87fa9b35ba2cd429b2a15b17d7c35fa209be2713fd12c66b9c0a44c7`。最新不可变交付包包含 255 SYMBOL、255 SCREEN、415 API，共 925 资产，SHA256 为 `705baf1e05601152ff8d214e3ce43455a802f18b6551a135278257c50022169e`；原始 405 入口中 254 可编译，151 明确阻塞。资产经真实 Controller 和物理 SQLite 关闭重开后逐项比较、幂等及跨租户检查通过，结果为 `SOURCE_ARTIFACT_IMPORT assets=925 symbols=255 reopened=true shared=true idempotent=true`，定向测试 1/1、退出 0、耗时 151828ms。上一版 918 资产包（`bb60c616…`，`assets=918 symbols=253`、150215ms）保留为历史基线。

宿主鉴权桥用真实 `TenantSelect`、登录会话、权限、Axios 请求客户端、`HtmlLiveLayer` 和沙箱 iframe 取得浏览器 **6/6**。首帧快照与真实请求携带登录租户；点击租户后会话租户 `1→2`、revision `0→1`、iframe 实例 token 改变，后续请求携带 `visit-tenant-id: 2`；普通用户看不到选择器，也不请求租户列表。测试期间零页面异常、零外部请求。

iframe 只允许 `snapshot` 和 `setVisitTenantId` 两个方法，不暴露 token、refresh token、Storage 或父页面 DOM。桥严格校验 iframe 来源、request ID、并发、超时与取消；租户改变时销毁并重建 iframe，父窗口再次校验 `super_admin`，iframe 保持 `sandbox="allow-scripts"` 的不透明源。因此全局共享图元不会自动获得宿主身份或业务接口权限。

类型与浏览器复验命令：`npm run test:host-auth-canvas:types`、`CHROME_EXECUTABLE=/path/to/chrome npm run test:host-auth-canvas:browser`。浏览器证据在 `ui/artifacts/host-auth-canvas/`，报告 SHA256 `29fdbc515d0fef51785660d9356a93036c9855c61063fcd29c24875218674846`，超管与普通用户截图分别为 `e62d75066d426a3ccc3b161a54db83e450d7231155b02ebda95d0becd107f4f9` 与 `82dc100cabd4a5d729c318c08ca611f55b64828d9947c33dab4217818052dc45`。

下一断点使用远端 `/opt/page-symbol-assets-20261113/output/remaining-blockers-final-252-v1.json`（SHA256 `f43348e96f65061f83d4d4dd8d516c4aae2e8a71527facf2874e14dc6a8199`）。153 个阻塞入口按能力重叠统计为 58 个路由表、48 个构建环境、47 个私有上下文、29 个 HTTP provider、19 个组件 provider、18 个未安装包、11 个未解析导入、10 个执行编译失败、8 个导入编译失败、1 个模块编译失败、1 个未知全局组件和 1 个权限桥；分类存在重叠，不能相加。先验证 `@/locales`、模板示例别名及只读 `virtual:page-catalog` 的 owner-aware 闭包，再依次处理宿主构建/私有上下文、HTTP/组件 provider、路由表与编译失败。252/405 仍不是全量完成。

## 2026-11-14 多文件图元：画布预览、铺满画布与属性字段

三处用户可直接感知的缺陷，成因互不相同，改动各自独立：

**1) 多文件图元在画布上只剩一个空框。** 两个叠加根因：

- 「是否实时渲染」的判据只认 `html.vueSource`，不认 `html.sourcePackage`。多文件图元只有后者，于是编辑态被当成「无活体文档」跳过。现统一走 `canvas-kernel` 的 `isLiveVueSymbol(symbol)`（=`Boolean(html.vueSource || html.sourcePackage)`），`DrawingCanvas` 的两处判断都用它，不再各写一份字段名。
- 沙箱文档的存储命名空间要求 `租户 / 文档 / 图元` 三段非空，而宿主的 `getVisitTenantId()` / `getTenantId()` 在未选租户时返回**空串**；`'' ?? 兜底` 仍是 `''`，`htmlStorageNamespace` 抛错后被 `liveDocumentFor` 的 `catch` 吞掉，最终表现成「该节点没有活体文档」。`htmlStorageScope()` 改用 `||` 兜底到 `anonymous`。**空串能被 `??` 挡住是错误直觉**，凡是用 `??` 做「没值就用默认」的地方都要先确认上游返回的是 `null` 还是 `''`。

**2) 铺满画布。** 属性面板「空间位置」页新增「铺满画布」按钮：一次算清 `x=0, y=0` 与等比缩放 `min(宽比, 高比)`（缩放上限仍是 scene 校验的 8 倍，留边不裁切）。配套两处必须同时存在，否则按钮看着像失效：

- 图元定义尺寸可编辑（「编辑全局图元」的宽/高，16–1024）。128×128 的图标定义放到 1440×900 画面上最多放大 8 倍仍差 1280px，只能留边；整页级图元应按画幅定义（1440×900 建议 1024×640，缩放 1.40625）。
- `scene.mjs` 的 `clampNodePosition` 原来把右/下边界写成 `Math.max(symbol.width, 144) * scale`，对 1024×640 的图元算出的 `width - maxX` 为负，`x` 被夹到 112.5，铺满永远差一截。现在右/下边界按「图元自身可视盒」与「标签包围盒」取大者，并把「左留白 16px」与「右边不出画布」这对矛盾在「图元比画布宽」时以左边界贴齐为准。

**3) 图元自身属性不在浮动属性框里可配。** 新增 `symbol-source-package/props-contract.mjs`，用 `vue/compiler-sfc` 的 `parse` + `babelParse` + `walk` 读入口 SFC 的 `defineProps<Props>()`、`withDefaults(defineProps<Props>(), {...})`、`TSInterfaceDeclaration`、`TSTypeAliasDeclaration`，输出 `{name, type, required, default}`；`SourceComponentPropsEditor` 据此渲染真实输入框（boolean→checkbox、number→number、其余 text），改一项即时 `apply()`（走 `normalizeSymbolConfig`，可撤销）。对象/数组/外部类型仍归 JSON 兜底，原「组件参数（JSON）」文本框与「应用组件参数」按钮保留。

属性契约解析两个健壮性缺口同期修掉：`vue/compiler-sfc` 的 `parse` / `babelParse` 抛的是异常而不是 `errors` 诊断对象，语法错误的图元会让整个属性面板崩掉；现两者各自 `try/catch` 返回 `[]`，保存路径不再被属性解析失败挡住（顺带修掉 `propsOfSfc` 把 `descriptor` 当返回值用的取值错误）。新增 `symbol-source-package/props-contract.test.mjs`（7 例：泛型 `defineProps` 的必填/可选判定、`withDefaults` 字面量默认值、interface/type 两种写法、对象/数组/联合降级 `unknown`、数组式与对象式 `defineProps` 返回空表、入口文件优先级、语法错误与空串不抛）。

画布落位另有 `graphics/scene.test.mjs`（5 例）锁定 `clampNodePosition`：1024×640 图元按 1.4063 铺满得 `x=0,y=0`；比画布宽的图元贴左边界而不是被钳到中间；小图标仍按 144×145 标签框夹取（右 1296、下 746、左 16）；整页图元下边界按 `height+26`（600→234）；`local` 模式不夹取。`ui/package.json` 新增 `test:drawing-scene:model`。

验收分两处，证据都在 182 构建机（`/opt/wt-drawing-20261114`，宿主机器硬链接树 + `node_modules` 复用；本机只做编辑与只读核对）与 dev server 手工核对：

- `node --test symbol-source-package/*.test.mjs symbol-draft symbol-html-model catalog scene` → **69 pass / 0 fail**
- `npm run test:drawing-scene:model` → 5 pass
- `vue-tsc --noEmit` 及引用 `DrawingCanvas.vue` 的切片配置（`tsconfig.pages.json`、`tsconfig.symbol-composition.json`、`scripts/code-in-database`、`source-component-props`、`source-component-runtime`、`source-component-inputs`）全部 EXIT=0
- `verify-source-component-props.mjs`（`CHROME_EXECUTABLE=…chrome-headless-shell`）→ 6/6 PASS
- 本机 dev server `127.0.0.1:5174` + agent-browser 人工核对：图元 `custom_10`「首页概览（多文件）」定义改为 1024×640 并落库后，工坊列表重载读回 `w=1024,h=640` 且 `sourcePackage.files` 仍为 7；画布出现 1 个 `.html-live-node` + iframe（修复前 0 个）；点「铺满画布」后节点几何 `x=0,y=0,scale=1.4063`，实测 iframe 盒 1438×899（画布 1440×900）；属性框列出 `title/subtitle/label/value` 四个字段，改 `label` 后 `node.config.componentProps.label` 同步且预览随之变化；图元尺寸输入框 5000→1024、8→16 双向夹取正常。

属性入口的可见条件也一并收口：原来 `SelectionInspector` 只认 `html.sourcePackage`，单文件 Vue 图元（`html.vueSource`）即使写了 `defineProps` 也永远看不到字段表。现按「有源码就是活体图元」判据同时认两者，与 `isLiveVueSymbol` 一致。

另修一条过期的浏览器断言：`ui/scripts/verify-source-component-runtime.mjs` 仍断言沙箱是 `allow-scripts`，而 `htmlLiveDocument` 自 `9530ed59` 起就是 `allow-scripts allow-forms`（编辑器分支要 submit 事件，且始终不带 `allow-same-origin`）。改成按实际名单断言并显式断言不含 `allow-same-origin`，复跑 **6/6 PASS**。

未验收（三项都不是本轮代码问题）：`test:html-symbol:browser` 需要外部 `HTML_SYMBOL_FILE` 样例、`test:source-component-inputs:browser` 需要 `MODBUS_SOURCE_PACKAGE`，仓库不带这两个输入；`test:symbol-source:browser` 的独立 vite 在 `/opt/wt-drawing-20261114` 里解析不到 `vue-i18n` / `@ui-kit/host`（原树同样解析不到，属脚本自身的 alias 缺口，需在有完整 `npm ci` 的树上跑）。
