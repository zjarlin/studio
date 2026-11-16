# 按钮图元插件（button-widgets）

把图标按钮、状态按钮、分段控件、工具条、急停、步进、下拉、复位与计数徽标做成可直接拖入画布的小尺寸图元。
18 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体业务动作。

与 `control-widgets` 的分工：`control-widgets` 里的按钮是**基础三件套**（主按钮 / 危险按钮 / 按钮组），
这里是**形态补充**——把 SCADA 页面上常见的图标按钮、分段切换、工具条、急停盘与计数器单独成图元，
可以按需挑着用，不必为了一个图标按钮拉一整块面板。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂。
- `index.mjs`：按钮图元的**唯一事实源**。图元编码 `BUTTON_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `button-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、双态/复选按钮配色与文字、分段按钮唯一高亮、工具条七格图标各就各位、步进三分区不重叠、计数数字不越出气泡、文字越界与互压。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 图标按钮 | `button-icon` | 40×40 | —（正方形底板 + 加号） |
| 图标文字按钮 | `button-icon-text` | 128×32 | `label` |
| 成功按钮 | `button-success` | 96×32 | `label` / `okColor` |
| 警告按钮 | `button-warning` | 96×32 | `label` / `warnColor` |
| 幽灵按钮 | `button-ghost` | 96×32 | `label` |
| 链接按钮 | `button-link` | 96×32 | `label` |
| 圆形按钮 | `button-round` | 48×48 | —（圆底 + 加号） |
| 急停按钮 | `button-emergency` | 88×88 | `label` / `hint` / `stopColor` |
| 双态按钮 | `button-toggle` | 112×32 | `pressed` / `onText` / `offText` |
| 分段按钮 | `button-segmented` | 240×34 | `seg1`…`seg3` / `active` |
| 复选按钮 | `button-checkbox` | 132×32 | `checked` / `label` |
| 加载按钮 | `button-loading` | 128×32 | `label` |
| 按钮工具条 | `button-toolbar` | 320×38 | `stopColor` |
| 悬浮操作球 | `button-fab` | 56×56 | —（圆底 + 加号） |
| 步进按钮 | `button-stepper` | 168×34 | `value` |
| 下拉按钮 | `button-dropdown` | 136×32 | `label` |
| 复位按钮 | `button-reset` | 108×32 | `label` |
| 计数按钮 | `button-badge` | 128×36 | `label` / `countText` / `stopColor` |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`；专用色另有 `okColor`、`warnColor`、`stopColor`，都可在属性面板改。
- 双态切换只由布尔参数决定：`button-toggle` 的 `pressed`（按下=强调色实底+白色文字，弹起=白底+描边+深色文字）、`button-checkbox` 的 `checked`（未选中不再残留对勾）。
- 分段按钮的 `active` 从 1 开始，三段等宽；越界值等于无高亮，不会同时点亮两段。
- 工具条七枚图标各自绑定自己的格子中心（列表 / 宫格 / 加号 / 删除 / 下载 / 上传 / 更多），删除图标用 `stopColor` 单独给色；两条竖线把「编辑 / 危险 / 导入导出」三组分开。
- 模板只描述几何。点击、二次确认、提交、加载态切换由画布 `eventBindings` 或宿主组件完成；本插件不发请求、不持久化状态。
- 加载按钮的「转圈」用三段圆弧拼出断口感——模板不支持 `stroke-dasharray`，不要改回虚线写法（会被白名单直接丢掉）。
- 参数名在 `:attr` 里不能加引号（写成 `'textColor'` 会求值成字符串字面量，渲染出非法颜色），统一写成裸标识符 `textColor`；这条已由测试覆盖。
- 示例数据统一使用「示例 / Demo / 示例设备」口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-ui/src/plugins/button-widgets/index.mjs
node --test studio/packages/biz/scada-ui/src/plugins/button-widgets/button-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:button-widgets:model
```

用例覆盖：默认模板与静态预览一致、实例配置隔离、注册归一化与 JSON 重载、SVG 使用真实尺寸、
双态/复选按钮按下与弹起两种配色和文字、「未选中不残留对勾」、分段按钮 `active=1/2/3` 永远只有一块实心底且宽高一致、
工具条七格里每格都有且只有一个图标（按 30×26 的格子几何筛，不靠 parts 下标）、
步进按钮三分区不重叠且不越界、计数数字落在气泡内，以及「文字不越界、不互压」的布局回归（全角按 1em、半角按 0.56em 估算宽度）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「按钮」分类与 18 个图元；拖入双态按钮、分段按钮与按钮工具条，
切换 `pressed`、把 `active` 改成 1…3，确认底色与文字同步且只有一处高亮；导出 SVG 检查尺寸、七枚图标位置与强调色。
