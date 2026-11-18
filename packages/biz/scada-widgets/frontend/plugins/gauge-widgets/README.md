# 仪表·数值图元插件（gauge-widgets）

把指针表、半圆表、圆环进度、条形进度、分段进度、竖直液位、数值卡、双值对比、累计计数器、
状态数值、四联仪表、差值数值、阈值刻度条与数值趋势条做成可直接拖入画布的图元。14 个图元
全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不知道点位地址或报警规则。

与 `composite-widgets` 里「仪表 / 趋势 / 状态灯」几枚通用件的分工：那边是「一块表 + 一根针」
的最小组合，这里是**带量程刻度、带分区颜色、带阈值线、带多路并排**的读数件，适合拼装
工艺参数卡与班次统计面板。与 `switch-widgets` / `indicator-widgets` 的分工：那两个族表达
可操作档位与灯态，本族只表达**数值读数与进度外形**。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）、极坐标与弧线（`polar/arcPath/round2`）与 `createSymbol` 工厂。
- `index.mjs`：仪表·数值图元的**唯一事实源**。图元编码 `GAUGE_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。档位角度表（`FULL_STOPS` / `HALF_STOPS` / `RING_STOPS`）与指针（`needle`）、刻度线（`scaleTicks`）、刻度数字（`scaleLabels`）只在建模板时算一次，模板里不出现 cos/sin。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `gauge-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、指针档位唯一性与等距、圆环/分段点亮格数、连续条与液位的百分比伸缩与夹取、六位计数器取位、四联表四路独立、差值正负换箭头、阈值线位置与状态配色、文字越界与互压。
- 测试几何复用 `../widget-test-kit.mjs`（`lineAngle/pathBox/boxOf/centerOf/assertTextLayout`），该文件只被 `*.test.mjs` 引用，不进生产打包。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 圆形指针表 | `gauge-dial` | 240×200 | `level`（1…21，0…100 每 5 一格）/ `valueText` / `unit` |
| 半圆表 | `gauge-half` | 240×160 | `level`（1…11，每 10 一格）/ `valueText` |
| 圆环进度 | `gauge-ring` | 160×160 | `level`（1…24，从底部顺时针 24 段）/ `valueText` / `unit` / `title` |
| 条形进度 | `gauge-bar` | 300×76 | `percent` / `title` / `valueText` / `minText` / `maxText` |
| 分段进度 | `gauge-segment` | 300×48 | `level`（1…20，12 蓝 / 13–17 黄 / 18–20 红）/ `title` / `valueText` |
| 竖直液位 | `gauge-level` | 120×240 | `percent` / `title` / `valueText` / `minText` |
| 数值卡片 | `gauge-value-card` | 220×120 | `title` / `valueText` / `unit` / `deltaText` |
| 双值对比 | `gauge-value-pair` | 300×110 | `title` / `leftValue` / `leftTitle` / `rightValue` / `rightTitle` |
| 累计计数器 | `gauge-counter` | 260×104 | `value`（六位十进制）/ `title` / `unit` |
| 状态数值 | `gauge-status-value` | 240×96 | `statusColor` / `title` / `valueText` / `unit` / `statusText` |
| 四联仪表 | `gauge-grid` | 320×180 | `level1…level4`（1…8）/ `name1…4` / `value1…4` / `levelColor1…4` |
| 差值数值 | `gauge-delta` | 220×96 | `delta`（正负决定箭头）/ `upColor` / `downColor` / `title` / `valueText` / `deltaText` / `note` |
| 阈值刻度条 | `gauge-threshold-bar` | 300×72 | `percent` / `title` / `valueText` / `loloText` / `loText` / `hiText` / `hihiText` |
| 数值趋势条 | `gauge-spark-value` | 260×96 | `title` / `valueText` / `note`（折线为固定示意） |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`；状态数值另加 `statusColor`，差值数值另加上升/下降色，四联仪表每路各有一个 `levelColor`。
- **刻度角度只能在建模板时算**：表达式白名单里没有 `cos/sin/tan`，所以每个档位各生成一根
  `v-if="level === n"` 线段，模板只保留命中档位的那根。任何「按 level 算角度」的写法都会
  求值失败并回退静态 parts（表现为指针不动）。
- 档位参数是序号而不是物理量：`gauge-dial` 的 21 档对应 0…100（每 5 一格），`gauge-half` 的
  11 档对应 0…100（每 10 一格），`gauge-ring` 的 24 段从底部顺时针点亮，`gauge-segment` 的
  20 格前 12 格用强调色、13–17 格固定警告黄、18–20 格固定报警红（分区色不跟随 `accentColor`）。
- 开度类参数先经 `Max(0, Min(100, percent))` 夹取再折算行程：条形进度与阈值条按 `*2.68`
  （轨道内宽 268），竖直液位按 `*1.68`（罐内高 168）。`< 0` 与 `> 100` 都停在两端，不会把
  填充推出轨道或罐体。
- 读数与量程是**文本参数**（`valueText` / `minText` / `maxText`），不参与计算：宿主可以把
  `runtime.value` 预处理成字符串再写进来，也可以直接把文本接事件映射；本插件不做 `Round`/`Fixed`
  的自动格式化，避免与宿主的单位/精度约定打架。
- 累计计数器只吃整数 `value`：第 n 位写 `Int(value / 10ⁿ) % 10`，六位全部常驻（前导位显示 0），
  不隐藏高位。
- 差值数值的箭头由 `delta >= 0` / `delta < 0` 两条 `v-if` 互斥挑选，颜色分别取 `upColor` / `downColor`；
  `deltaText` 是独立文本，不与 `delta` 联动，宿主可以写「+2.3」也可以写「较上一时段上升」。
- 四联仪表用 `level1…level4` / `name1…4` / `value1…4` / `levelColor1…4` 四组平行参数，模板里
  `v-if="level2 > 3"` 这类取值都写成裸标识符插值（例如 `{{value${n}}}` 在工厂函数里拼成
  `{{value2}}`），不引用 JS 局部变量。
- 模板只描述几何。真实取数、单位换算、阈值判定、报警置色、闪烁与复位都由宿主 `runtime.value`、
  `eventBindings` 或外部组件完成；本插件不发请求、不持久化状态、不设定时器。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`）。
- 参数名在 `:attr` 里不能加引号（写成 `'percent'` 会求值成字符串字面量），统一写成裸标识符。
- 示例数据统一使用「进水 / 出水 / 加药 / 回流 / 开度 / 负荷 / 液位」中性口径，不包含具体客户、
  厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/gauge-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/gauge-widgets/gauge-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:gauge-widgets:model
```

用例覆盖：14 个图元编码唯一且参数声明与模板参数一一对应、默认模板与静态预览逐部件一致、
实例配置不污染另一实例或定义、注册/归一化/JSON 重载后外观不变、SVG 使用真实尺寸、
指针表与半圆表「每档只有一根指针」且档间角度严格等距、首尾档关于正上方对称、满量程刻度数字常驻、
圆环进度 0/1/24/999 档的点亮段数与熄灭段数、分段进度三色分区边界不串格、
条形进度与竖直液位在 `percent = 0/25/50/75/100` 单调伸缩且越界夹取、液面不越出罐体上下沿、
六位计数器在 `0/5/128430/999999` 的取位、四联仪表四路档位与颜色互不干扰、
差值数值正负只画一个箭头、双值对比左右读数分居分隔线两侧、状态数值色条与文字同色、
阈值条四条阈值线常驻且位置固定，以及「文字不越界、不互压」的布局回归
（全角按 1em、半角按 0.56em 估算宽度）。

负样本已逐条验证会变红再还原：`needle()` 的 `v-if` 改成恒真（两条指针表用例红）、
分段进度的分区色写死成 `accentColor`（分段用例红）、条形进度的 `travel` 去掉 `Min(100, …)`
（条形/阈值条用例红）、计数器取位写死成 `Int(value / 1) % 10`（计数器用例红）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「仪表·数值」分类与 14 个图元；拖入圆形指针表与半圆表，
把 `level` 依次改成 1 / 中间档 / 满档，确认只有一个指针且随档位顺时针转动、刻度数字不压线；
拖入圆环进度与分段进度核对点亮段数与三色分区；拖入条形进度与竖直液位把 `percent` 改成
`0/50/100/150`，确认填充不越轨、液面不越出罐体；拖入累计计数器把 `value` 改成 `0/5/128430`；
拖入差值数值把 `delta` 改成 `2.3` 与 `-2.3` 核对箭头方向；导出 SVG 检查尺寸与文字。
