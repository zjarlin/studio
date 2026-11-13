# 将代码存入数据库

需求来源：2026-11-13 用户要求先记录 feature。状态：**需求已记录，尚未实现与验收**。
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

以下是**规划的验收入口**，新脚本及新增用例尚未实现；命令列在这里不表示通过。安装、测试、构建和浏览器验收统一在 182 TeamCity 构建机执行。

| 标记 | 工作目录 | 命令 | 状态与职责 |
| --- | --- | --- | --- |
| M | 消费仓库根 | `node --test studio/packages/biz/scada-ui/src/graphics/symbol-source-package/*.test.mjs` | 规划新增：文件集、依赖、TS 编译、诊断与旧资产兼容 |
| P | 消费仓库根 | `./kotlin test -m iot-scada` | 既有命令，源码包持久化、租户权限、版本与冲突用例待新增 |
| B | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a node scripts/verify-code-in-database.mjs` | 规划新增：真实工坊编辑、保存重开、独立预览、原生绘制与交互 |
| R | 消费仓库 `ui/` | `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser` | 既有 ComponentLayer 回归命令，不能代替 B |

每个场景引用上述标记。交付记录必须包含基线提交、构建及浏览器环境、执行命令与原始结果。浏览器证据包含组件渲染态截图、canvas 区域采样、真实点击/输入、更新与卸载验证，并通过负样本证明断言会失败。普通 DOM 覆盖层可见不算 canvas 已绘制。

## 分阶段交付

1. 打通一个纯组件的多文件源码包：TS、子组件、CSS、保存、重开编辑、独立预览。
2. 打通数据库组件运行到 HTML-In-Canvas，验证状态更新、输入、几何变换与卸载。
3. 选取现有展示、表单、数据页面逐批迁移，明确宿主依赖并验证行为等价，再删除重复实现。

## 明确不做

本次只记录需求，不执行迁移或删除生产代码。不承诺任意 npm 工程零改动运行，不将后端业务、鉴权或通用运行基础设施搬入纯组件；不通过取消现有隔离来解决依赖问题。不预设已能覆盖“大部分页面”，覆盖率由后续页面清单与迁移验收确定。

## 2026-11-13 第一阶段实现进度

以上原始需求保持不变。现已新增 `packages/biz/scada-ui/src/graphics/symbol-source-package/`，实现版本 1 的 `entry/files/dependencies` 契约、UTF-8 限额、规范路径与依赖校验、包内相对导入，以及 Vue SFC + TS/JS/mjs + CSS 编译。`compileSourcePackage` 接受宿主注入的 TypeScript API 与固定 Vue runtime，产物继续使用既有 HTML 图元 iframe 协议；没有新增任意 npm 加载、eval 或更宽的 iframe 权限。

支持 `previewEntry` 单独编译包内子组件；生成代码使用静态模块函数工厂。新增测试实际执行生成脚本并用真实 Vue SSR 检查组件树与输入更新，同时覆盖非法路径/导入、重复文件、限额、循环和失败诊断。M 命令已实现，远端结果另行记录；本机只做语法检查，不以此宣称测试通过。

此切片没有接 UI 或数据库。P/B 用例、文件树编辑、保存重开、权限/版本冲突与 canvas 原生绘制均未完成。源码限额为 32 文件 / 单文件 128 KiB / 总 512 KiB，HTML 上限 2 MiB；接入持久化时须与后端现有限额取更严格边界。暂不支持资源文件、循环导入、CSS 外链、跨资产依赖和依赖外部类型文件的 Vue 宏；TS 只做语法转换，不声称语义类型检查通过。编译器本身的浏览器打包与执行也待 B 验证。
