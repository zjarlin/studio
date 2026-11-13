# 将代码存入数据库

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

| 现有入口 | 当前能力 | 本需求要补的部分 |
| --- | --- | --- |
| `packages/biz/scada-ui/src/graphics/symbol-editor/vue-symbol-compiler.mjs` | 单文件 JS/CSS Vue SFC，只接受 Vue/ECharts 导入 | TS、多文件依赖、资源与声明依赖解析、文件级诊断 |
| `packages/biz/scada-ui/src/graphics/symbol-editor/SymbolHtmlEditor.vue` | 单段源码编辑、预览、保存 | 组件源码包编辑与子组件独立预览 |
| `packages/biz/scada-ui/src/graphics/symbol-components.mjs` | 注册宿主构建期组件，资产保存组件键 | 数据库源码资产的加载与版本管理，不能仅扩充注册表代替入库 |
| `packages/common/canvas-kernel/src/core/ComponentLayer.vue` | 可信构建期组件的原生绘制与 DOM 回退 | 数据库组件的执行边界和接入，需独立验证 |
| `lib/biz/iot/iot-scada/src/main/kotlin/site/addzero/biz/iot/scada/ScadaAssetValidation.kt` | 校验单份 `html.vueSource` 与编译后的 `html.source` | 文件集、入口、依赖及版本的前后端一致校验 |

现有资产受单条总字节边界约束；源码包、资源和编译产物的存储布局与体积策略需在实现设计中明确，不能默默截断源码。数据库具体表结构、编译部署位置和依赖打包方式尚未选定，本次不锁死技术实现。

## 与相关 feature 的边界

- [HTML-In-Canvas runtime](../html-in-canvas-runtime/README.md) 维护脚本、Vue、CSP 与执行边界；本 feature 维护组件源码入库及工坊创作闭环。入库不自动让作者代码成为可信宿主代码。
- [HTML-In-Canvas platform](../html-in-canvas-platform/README.md) 维护平台能力探测；只有原生 canvas 绘制证据才能算本需求的栅格化验收，DOM 回退需明确标识。
- [HTML-In-Canvas hittest](../html-in-canvas-hittest/README.md) 维护交互命中与事件仲裁。
- [一切皆图元](../everything-is-symbol/README.md) 维护图元组合、嵌套、状态作用域与图元弹窗；本 feature 提供其中可复用的源码组件资产。
- [已完成 ComponentLayer 切片](../../finished/html-in-canvas-component-layer/README.md) 仅证明既有构建期组件路径，不代表数据库源码接入已完成。

## 验收命令与交付证据

以下是验收入口；M 与前端夹具 B 已实现，P 的源码包持久化闭环仍未完成；命令列在这里不表示通过。安装、测试、构建和浏览器验收统一在 182 TeamCity 构建机执行。

| 标记 | 工作目录 | 命令 | 状态与职责 |
| --- | --- | --- | --- |
| M | 消费仓库根 | `node --test studio/packages/biz/scada-ui/src/graphics/symbol-source-package/*.test.mjs` | 已实现：文件集、依赖、TS 编译、诊断；旧资产兼容由编辑器模型回归覆盖 |
| P | 消费仓库根 | `./kotlin test -m iot-scada` | 既有命令，源码包持久化、租户权限、版本与冲突用例待新增 |
| B | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a node scripts/verify-code-in-database.mjs` | 已实现工坊前端内存保存夹具；真实数据库与原生绘制尚未接入 |
| R | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser` | 既有 ComponentLayer 回归命令，不能代替 B |

每个场景引用上述标记。交付记录必须包含基线提交、构建及浏览器环境、执行命令与原始结果。浏览器证据包含组件渲染态截图、canvas 区域采样、真实点击/输入、更新与卸载验证，并通过负样本证明断言会失败。普通 DOM 覆盖层可见不算 canvas 已绘制。

## 分阶段交付

1. 打通一个纯组件的多文件源码包：TS、子组件、CSS、保存、重开编辑、独立预览。
2. 打通数据库组件运行到 HTML-In-Canvas，验证状态更新、输入、几何变换与卸载。
3. 选取现有展示、表单、数据页面逐批迁移，明确宿主依赖并验证行为等价，再删除重复实现。

## 明确不做

当前切片仅推进源码包与工坊前端，不执行页面迁移或删除生产代码。不承诺任意 npm 工程零改动运行，不将后端业务、鉴权或通用运行基础设施搬入纯组件；不通过取消现有隔离来解决依赖问题。不预设已能覆盖“大部分页面”，覆盖率由后续页面清单与迁移验收确定。

## 2026-11-13 第一阶段实现进度

以上原始需求保持不变。现已新增 `packages/biz/scada-ui/src/graphics/symbol-source-package/`，实现版本 1 的 `entry/files/dependencies` 契约、UTF-8 限额、规范路径与依赖校验、包内相对导入，以及 Vue SFC + TS/JS/mjs + CSS 编译。`compileSourcePackage` 接受宿主注入的 TypeScript API 与固定 Vue runtime，产物继续使用既有 HTML 图元 iframe 协议；没有新增任意 npm 加载、eval 或更宽的 iframe 权限。

支持 `previewEntry` 单独编译包内子组件；生成代码使用静态模块函数工厂。新增测试实际执行生成脚本并用真实 Vue SSR 检查组件树与输入更新，同时覆盖非法路径/导入、重复文件、限额、循环和失败诊断。M 命令已实现，远端结果另行记录；本机只做语法检查，不以此宣称测试通过。

当前已完成下述工坊前端接线与内存保存重开夹具；后端源码包模块测试由主流程完成。真实 HTTP 保存重开、权限/版本冲突的完整应用链路与 canvas 原生绘制仍未完成。源码限额为 32 文件 / 单文件 128 KiB / 总 512 KiB，HTML 上限 2 MiB；接入持久化时须与后端现有限额取更严格边界。暂不支持资源文件、循环导入、CSS 外链、跨资产依赖和依赖外部类型文件的 Vue 宏；TS 只做语法转换，不声称语义类型检查通过。编译器本身的浏览器打包与执行已在下述生产夹具中验证。

### 工坊前端接线（同日，目标类型与生产浏览器验收通过）

`SymbolHtmlEditor` 已增加「多文件 Vue 组件」模式；旧 HTML/SVG/单文件 Vue 路径保留。多文件编辑器提供文件标签、新增/删除、入口选择、独立子组件预览、标签与数值样例输入；编译器与 TypeScript 按需加载。错误草稿保留上次成功 iframe，保存动作总是重新编译正式入口，失败不返回载荷。`symbol-draft` 与 HTML 模型将文件集存入 `content.html.sourcePackage`，编译 HTML 仍为 `content.html.source`，重开克隆文件集且保留端口与信号。

纯契约已下沉到 `packages/common/canvas-kernel/src/template/source-package.mjs`，工坊与内核共享唯一 JS 校验；未知键显式拒绝。实际后端总资产边界为 **4 MiB**，前端按源码包保存载荷的 JSON UTF-8 字节检查，不扩大服务器限额。

新增 `ui/scripts/verify-code-in-database.mjs`：构建生产模式的工坊夹具、启动静态预览，再用真实 Chrome 输入编辑源码，验证包保存载荷与重开、子组件预览、样例输入、CSS、失败保留预览与拒绝保存、卸载 iframe。证据输出在 `ui/artifacts/code-in-database/`。该夹具只作内存保存，不连接数据库；也不宣称原生 canvas 绘制已通过。

182 验收命令：

```bash
node --test studio/packages/biz/scada-ui/src/graphics/symbol-source-package/*.test.mjs studio/packages/biz/scada-ui/src/graphics/symbol-editor/symbol-draft.test.mjs studio/packages/biz/scada-ui/src/graphics/symbol-editor/symbol-html-model.test.mjs
cd ui
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit -p tsconfig.code-in-database.json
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
