# 场景模型、图元目录与纯协议功能包（@zjarlin/scada-kernel）

画布下面那一层「数据长什么样」：图纸的数据结构、图元目录接口、运行态读数与状态、绑定/事件/装饰的校验、
FBD 与组合图元的**模型**、工业三维场景 DSL，以及 JVM 侧也在用的脚本解释器。整包零 Vue、零 HTTP、零路由，
所以它既是编辑器的底座，也是运行器、发布页与后端求值器共用的同一份事实源。

单独成包的理由不是文件多，而是**依赖方向**：`scada-host` 依赖它，`scada-editor` / `scada-fbd` / `scada-cad` /
`scada-flow` 依赖它，`scada-runtime` 依赖它，`scada-ui` 装配它。把这些纯函数留在编辑器包里，
任何「只想跑一张图纸」的宿主都得连带装上 Leafer、Monaco 与整套属性表单；反过来后端求值器也没法复用。
装这一个包得到的是一套可以被 Node 直接 `import` 的场景协议，装不到任何界面。

## 目录

| 目录 | 职责 |
| --- | --- |
| `frontend/graphics/scene-core.mjs` | 场景核心：节点/连线/形状的规范化与校验、命令应用、SVG 导出入口；不感知组合图元 |
| `frontend/graphics/scene.mjs` | 场景 facade：在 core 之上注入组合图元递归校验器，对外只认这一个入口 |
| `frontend/graphics/catalog.mjs` | 图元目录**兼容入口**，实体在 `common/canvas-kernel/frontend/catalog/catalog.mjs` |
| `frontend/graphics/runtime.mjs` | 运行期读数：工程属性合并、填充比例、数值格式化、外观规则求值、点位绑定 |
| `frontend/graphics/runtime-state.mjs` | 运行态状态表与表单仓库：显示条件（`visibleWhen`）解析与匹配 |
| `frontend/graphics/decoration.mjs` `state-swatches.mjs` `symbol-label.mjs` `text-fit.mjs` | 装饰件、状态取色、标签默认值、文本换行/溢出/字号自适应 |
| `frontend/graphics/input.mjs` `events.mjs` `interaction-events.mjs` `runtime-events.mjs` `keyboard.mjs` | 图元可写输入、事件绑定与动作校验、交互/运行事件类型、快捷键声明 |
| `frontend/graphics/capabilities.mjs` `inspector-tabs.mjs` `palette.mjs` `selection-edit.mjs` | 图元能力开关、属性页签注册、调色板分组与选择编辑补丁 |
| `frontend/graphics/fbd/model.mjs` | 功能块图的**模型**：端口、类型、连边与环检测（求值引擎在 `scada-fbd`） |
| `frontend/graphics/composition/model.mjs` | 组合图元模型：零件/端口映射与递归校验 |
| `frontend/protocol/industrial-scene-dsl.mjs` | 工业三维场景 DSL v1：设备族、端口、管线、体积上限与校验 |
| `frontend/runtime/script.mjs` `assets.mjs` | 转发 `lib/biz/scada/src/main/resources/scada-runtime/*.mjs`：JVM 与前端同一份解释器/资产校验 |
| `frontend/runtime/html-script-engine.mjs` | 把共用解释器接到 canvas-kernel 的 HTML 图元注入点上 |
| `frontend/project-assets/data-binding.mjs` | 业务数据绑定取数：去重、超时、列表/记录/总数三种形态 |
| `frontend/flow/flow-graph.mjs` | 流程画布的纯内核：节点目录、图校验、自动布局、不可变编辑操作 |
| `frontend/types/scada.ts` | 图元动作等结构类型 |

`catalog.mjs` 与 `runtime/script.mjs`、`runtime/assets.mjs` 都是 `export *` 的转发文件：**不要在这里改实现**，
改 `common/canvas-kernel`（目录/模板）或 `lib/biz/scada`（脚本与资产校验）。转发文件的好处是前端与 Kotlin
求值器读同一份源码，不会出现「前端能算、后端算不了」。

## 画面底色与 CAD 底图

`DrawingScene` 有两个画面级显示字段，都是**图纸属性**，不是铺满画布的矩形图元：

| 字段 | 取值 | 用途 |
| --- | --- | --- |
| `background` | `#rrggbb` | 画面底色；不写时跟随主题 |
| `backgroundImage` | `data:image/{svg+xml,png,jpeg,webp};base64,…` | CAD 整套图纸渲染出的底图 |

`validateScene` 是白名单，两个字段必须显式放行才能保存后刷新仍在。底图只接受内嵌 data URL
（拒绝外链、明文 SVG、非图片 MIME 与超过 16 MiB 字符的串），不参与节点/形状/连线计数；
`exportSceneSvg` 会先铺底色、再输出 `<image>`，最后才是连线、形状与图元，保证导出图与画布层级一致。
组合图元的 `local` 导出不铺外层底图和底色。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/canvas-kernel` | `peerDependencies: workspace:*` | 图元目录实体的唯一事实源；模板/装饰也来自这里 |
| 仓库内相对路径 `common/canvas-kernel/frontend/**` | 源码直引 | 目录、模板、事件表、DAG 布局 |
| 仓库内相对路径 `lib/biz/scada/src/main/resources/scada-runtime/**` | 源码直引 | 与 JVM 共用的脚本与资产校验 |

**只能依赖 `canvas-kernel` 与后端资源目录，不能反向被它们依赖**：kernel 里出现 `vue`、`element-plus`、
`axios` 或任何 `@scada-*` 别名都是缺陷（当前 `grep "from 'vue'"` 为 0）。需要界面或请求时，把数据交给上层包。

## 边界

- 不做渲染：不 import `leafer-ui`、不碰 DOM 布局；唯一的 DOM 触碰是 `text-fit.mjs` 里用离屏 canvas 量字宽，
  且 `typeof document === 'undefined'` 时退回确定性估算，因此 Node 下可跑。
- 不做请求：`data-binding.mjs` 只接受调用方注入的 `request`，包内没有 URL 常量。
- 不做路由与身份：不认登录态、不认识菜单；`scada-host` 才持有这部分契约。
- 不装组件：整包没有一个 `.vue`。属性面板、工具条、图元编辑器都在各自的功能包里。
- 组合图元与 FBD 在本包只有**模型**；求值引擎（BaklavaJS）与呈现分别在 `scada-fbd` 与编辑器。

## 验收

纯函数测试，本机可跑（无需安装依赖）：

```bash
cd /path/to/<repo>
node --test studio/packages/biz/scada-kernel/tests/*.test.mjs
```

2026-11-21 本地实测（走宿主别名钩子，11 个文件）：`# tests 89 / pass 89 / fail 0`。
类型检查本地可跑（`cd ui && bun run typecheck`），生产打包（`bun run build`）在 182 TeamCity 执行。
