# 基础控件插件（control-widgets）

把按钮、拨动开关、旋钮、指示灯、数值/趋势、报警徽标、确认弹窗与页签做成可直接拖入画布的小尺寸图元。
14 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体业务接口。

与 `composite-widgets`（整块页面内容）的分工：这里是「单个控件」，尺寸小、可并排堆叠，适合拼装仪表板。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂。
- `index.mjs`：基础控件的**唯一事实源**。图元编码 `CONTROL_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `control-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、开关/指示灯/弹窗状态、柱状图与报警色、文字越界与互压。

## 图元清单

| 图元 | 编码 | 尺寸 | 用途 |
|---|---|---|---|
| 主按钮 | `control-button-primary` | 96×32 | 强调色实心按钮 + 文字参数 |
| 危险按钮 | `control-button-danger` | 96×32 | 停止/删除类红色实心按钮 |
| 按钮组 | `control-button-group` | 220×36 | 启动/停止/复位三枚按钮并排 |
| 拨动开关 | `control-toggle-switch` | 140×40 | 胶囊开关 + 手柄随状态左右移动 + 状态文字 |
| 旋钮 | `control-knob` | 120×120 | 圆盘刻度 + 指针 + 说明文字 |
| 指示灯 | `control-indicator-light` | 88×88 | 亮/灭双态圆灯（灭灯回落灰色） |
| 灯板 | `control-light-bank` | 240×48 | 三路状态灯与分隔线 |
| 数值显示 | `control-value-display` | 160×72 | 标题 + 大号读数 + 单位 |
| 迷你趋势 | `control-sparkline` | 220×80 | 折线趋势占位 + 读数 |
| 迷你柱状图 | `control-bar-chart` | 220×80 | 五根柱高由参数给定 |
| 报警徽标 | `control-alarm-badge` | 110×32 | 胶囊徽标 + 级别色 + 文字 |
| 报警横幅 | `control-alarm-banner` | 360×48 | 左侧级别色条 + 内容 + 时间 + 操作 |
| 确认弹窗 | `control-dialog` | 320×200 | 标题栏 + 正文 + 取消/确认，可按参数隐藏 |
| 页签栏 | `control-tabs` | 320×44 | 三段页签，首段为选中态 |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`。
- 状态与内容参数按图元命名（`switchOn`、`lit`、`visible`、`label`、`bar1`…`bar5`、`levelColor` 等），全部可在属性面板逐项覆盖。
- 模板只描述几何。点击、提交、切换页签、弹窗确认等交互应由画布 `eventBindings` 或宿主组件完成；本插件不发请求、不持久化用户输入。
- 弹窗隐藏态保留一张 `fill="none" stroke="none"` 的占位卡面：模板求值为空会被内核判为失败并回退静态 `parts`，导致「隐藏的弹窗又画出来」。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`），模板里也不能引用 JS 局部变量；因此柱状图高度直接写参数名，越界由 `Min/Max` 收敛。
- 示例数据统一使用「示例 / Demo」口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/control-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/control-widgets/control-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:control-widgets:model
```

用例覆盖默认模板与静态预览一致、实例配置隔离、注册归一化、SVG 尺寸、开关手柄位移与配色、灭灯回落、弹窗隐藏、柱高越界不产生 `NaN/Infinity`、报警级别色，以及「文字不越界、不互压」的布局回归（全角按 1em、半角按 0.56em 估算宽度）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「按钮 / 开关·旋钮 / 指示灯 / 仪表·数值 / 趋势·图表 / 报警 / 弹窗 / 导航」分类与 14 个图元；拖入拨动开关、指示灯与确认弹窗，切换 `switchOn` / `lit` / `visible` 后画布实时更新；导出 SVG 检查尺寸、文字与状态色。
