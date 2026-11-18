# 趋势·图表图元插件（chart-widgets）

把折线、面积、双序列、柱状、条形排行、堆叠柱、饼图、环形占比、玫瑰图、占比条、
雷达图、散点、热力格与时段甘特做成可直接拖入画布的图元。14 个图元的几何全部由
`renderSymbolTemplate` 求值，**折线顶点、柱高、扇区颜色、雷达顶点都随数值参数实时变化**，
不是画死的示意图。插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，采样序列由宿主写入参数。

与 `gauge-widgets` 的分工：那个族是「单个读数 + 量程刻度」，本族是「多值序列 + 坐标轴」。
与 `composite-widgets` 的趋势卡片分工：那边折线是固定装饰，这里的折线会跟着 `v1…v6` 变形。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器、通用配色 `common`、几何元素工具
  (`rect/line/path/label/dot`)、角度几何 (`polar/arcPath/wedgePath/round2`) 与 `createSymbol` 工厂。
- `index.mjs`：趋势·图表图元的**唯一事实源**。图元编码 `CHART_WIDGET_CODES`、属性声明、模板源码
  与默认参数都在这里。坐标换算（`clamp/yOf/columns`）、动态折线（`dynPolyline`）、面积闭合
  （`dynArea`）、饼图扇区（`pieWedges`）、玫瑰扇区（`roseSector`）、雷达五轴（`RADAR_AXES`）
  都是建模板时的字符串拼装，模板里只出现白名单表达式。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明。
- `chart-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、
  折线顶点随值上下移动、面积闭合到基线、两条序列互不串值、柱高与条形宽度成比例、
  堆叠三段自下而上相接、饼图按累计占比分色、玫瑰半径外扩、雷达顶点沿各自轴伸缩、
  热力三档分色、甘特右端截断、文字越界与互压。
- 测试几何复用 `../widget-test-kit.mjs`（`boxOf/centerOf/assertTextLayout`），
  该文件只被 `*.test.mjs` 引用，不进生产打包。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 折线趋势 | `chart-line` | 360×220 | `v1…v6` / `title` / `valueText` / `unit` / `legendText` / `startText` `midText` `endText` |
| 面积趋势 | `chart-area` | 360×220 | 同上 + `areaColor` |
| 双序列趋势 | `chart-multi-line` | 380×240 | `v1…v6` / `w1…w6` / `secondColor` / `legend1` `legend2` |
| 柱状图 | `chart-bar` | 360×220 | `v1…v6` / `title` / 三段轴标签 |
| 条形排行 | `chart-bar-horizontal` | 360×220 | `v1…v5` / `n1…n5` / `color1…color5` |
| 堆叠柱 | `chart-stack` | 360×220 | `a1…a4`（上）/ `b1…b4`（中）/ `c1…c4`（底）/ `secondColor` / `thirdColor` |
| 饼图 | `chart-pie` | 260×240 | `p1…p4`（占比）/ `color1…color4` / `emptyColor` / `label1…label4` |
| 环形占比 | `chart-donut` | 260×240 | 同上 + `valueText` / `unit` |
| 玫瑰图 | `chart-rose` | 220×220 | `v1…v6`（半径）/ `color1…color4` / `t1…t6` |
| 占比条 | `chart-share` | 300×96 | `p1…p4` / `color1…color4` / `label1…label4` |
| 雷达图 | `chart-radar` | 260×240 | `v1…v5` / `name1…name5` / `areaColor` |
| 散点图 | `chart-scatter` | 340×220 | `v1…v7` / `valueText` / 三段轴标签 |
| 热力格 | `chart-heatmap` | 340×220 | `h1…h12` / `lowColor` `midColor` `highColor` / `cellTextColor` / 三档图例 |
| 时段甘特 | `chart-gantt` | 380×200 | `start1…start4` / `dur1…dur4` / `task1…task4` / `color1…color4` |

## 配置与交互边界

- **数值一律按 0…100 归一再换算**：`clamp()` 把参数夹在 `Max(0, Min(100, x))`，越界值停在两端；
  柱高与条形宽度再乘比例尺。占比条的四段宽度按 `*2.6` 累加，合计 100 时正好铺满 260px 轨道。
- **动态坐标是字符串拼接出来的**：模板表达式白名单只有 `Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`，
  没有 `cos/sin`，也没有取整格式化。所以折线写成 `` `'52,' + (168 - v1)` `` 再拼成 `points`；
  面积写成 `M … L … Z` 的 `d`；饼图与雷达的顶点在建模板时按角度算成常量系数，模板里只做乘加。
- **饼图不是按角度切**：60 块固定 6° 扇区，每块按自己的中点百分比与 `p1 / p1+p2 / p1+p2+p3` 比较后取色，
  占比量化到 1.67%。真正的角度运算需要 `cos/sin`，白名单里没有。四段合计不足 100 时，
  剩余角度用 `emptyColor` 补满；合计超过 100 时，多出部分保持第四段颜色。
- **累计高度必须整体加括号**：堆叠柱的 `168 - a + b + c` 会被算成 `(168 - a) + b + c`，
  段位会一路往下漂、越过基线掉出绘图区。所以中段与顶段都写成 `bottom - (a + b)` 的形式。
- **甘特按剩余空间截断**：条宽 = `Max(0, Min(100 - start, dur)) * 2.36`，起点靠后时时长自动缩短，
  右端不会越出时间轴；`start = 100` 时宽度归零。
- 三个轴标签参数（`startText` / `midText` / `endText`）只画文字，不参与换算；
  真实时间刻度、采样序列与数据源刷新由宿主 `runtime.value` 或事件绑定写入。
- 模板只描述几何。点击、图例联动、下钻、缩放与实时刷新都由宿主组件完成；
  本插件不发请求、不持久化状态、不设定时器。
- 参数名在 `:attr` 里不能加引号，统一写成裸标识符。
- 示例数据统一使用「进水 / 出水 / 加药 / 回流 / 补水 / 排泥 / 一班 / 二班 / 三班」中性口径，
  不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/chart-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/chart-widgets/chart-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:chart-widgets:model
```

用例覆盖：14 个图元编码唯一且参数声明与模板参数一一对应、默认模板与静态预览逐部件一致、
实例配置不污染另一实例或定义、注册/归一化/JSON 重载后外观不变、SVG 使用真实尺寸、
折线「0 落基线 / 100 落顶线 / 单点抬升只动自己那段 / 横轴等距 / 圆点与顶点重合」、
面积路径闭合到基线、双序列两条折线不串值、柱高与数值成正比且越界夹取、
条形排行宽度递增、占比条四段首尾相接且 0 占比段不留缝、堆叠柱三段自下而上相接且总高等于三段之和、
饼图四段相等时不留空余色、单段 100% 时其余色不出现、玫瑰扇区随数值外扩、
雷达五顶点 0 值落圆心、100 值贴外沿、单指标拉满时只动一个顶点、
散点落点、热力格三档分色、甘特右端截断与零宽，以及「文字不越界、不互压」的布局回归
（默认值与「数值全部拉满」两组都跑）。

负样本已逐条验证会变红再还原：`clamp()` 去掉 `Max/Min` 夹取（柱状图红）、
面积路径去掉闭合 `Z`（面积用例红）、占比条累加起点写死成轨道左端（相接用例红）、
堆叠柱累计高度去掉整体括号（堆叠用例红）、甘特去掉剩余空间截断（甘特用例红）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「趋势·图表」分类与 14 个图元；拖入折线趋势把
`v1…v6` 改成 `0/0/0/0/0/0` 与 `100/100/100/100/100/100`，确认折线贴底与贴顶；
拖入饼图把 `p1` 改成 `100`、其余改成 `0`，确认只剩第一色；拖入雷达图把 `v1` 拉满、其余归零，
确认只有一个顶点外扩；拖入热力格把 `h1…h12` 改成 `0` 与 `100`，确认全部落低档与全部落高档；
拖入甘特把 `start1` 改成 `100`，确认第一条归零宽度；导出 SVG 检查尺寸与文字。
