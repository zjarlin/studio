# 报警图元插件（alarm-widgets）

把提示条、报警铃、报警列表、报警表格、确认卡、等级灯柱、统计格、时段趋势、详情卡、
报警弹窗、声音提示、搁置卡、联锁卡与报警时间线做成可直接拖入画布的图元。14 个图元的几何
全部由 `renderSymbolTemplate` 求值，**等级点亮段数、趋势柱高、状态文案配色都随参数实时变化**。
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不知道点位地址、阈值规则或通知渠道。

与 `control-widgets` 里「报警徽标 / 报警横幅」的分工：那两枚是单行摘要，这里补齐了
**列表、表格、详情、确认、搁置、联锁与时间线**这整套处理链路，并且带状态参数
（`level` 等级、`v1…v6` 频次、`state1…4` 处理状态）。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器、通用配色 `common`、
  几何元素工具 (`rect/line/path/label`) 与 `createSymbol` 工厂。
- `index.mjs`：报警图元的**唯一事实源**。图元编码 `ALARM_WIDGET_CODES`、属性声明、模板源码与
  默认参数都在这里。四级默认色写成模块常量 `EMERGENCY / MAJOR / MINOR / NOTICE`，
  灯柱、统计格、列表圆点、时间线节点共用同一组，改一处即全族同步。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明。
- `alarm-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、
  灯柱点亮段数、趋势柱高与夹取、状态三色互斥、列表与时间线分色、角标与两栏等宽、
  文字越界与互压。
- 测试几何复用 `../widget-test-kit.mjs`（`boxOf/centerOf/assertTextLayout`），
  该文件只被 `*.test.mjs` 引用，不进生产打包。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 报警提示条 | `alarm-bar` | 400×36 | `message` / `time` / `levelColor` |
| 报警铃 | `alarm-bell` | 64×72 | `count`（未读数）/ `label` / `levelColor` |
| 报警列表 | `alarm-list` | 340×160 | `level1…4` / `item1…4` / `time1…4` |
| 报警表格 | `alarm-table` | 400×180 | `levelColor` / `okColor` / `time1…4` / `point1…4` / `text1…4` / `state1…4` |
| 报警确认卡 | `alarm-ack-card` | 320×150 | `title` / `message` / `field1` `value1` / `field2` `value2` / `cancelText` / `confirmText` / `levelColor` |
| 报警等级灯柱 | `alarm-level-light` | 132×200 | `level`（0…4，逐级点亮） |
| 报警统计格 | `alarm-stats` | 360×90 | `level1…4` / `count1…4` / `label1…4` |
| 报警时段趋势 | `alarm-trend` | 340×180 | `v1…v6`（0…100）/ `t1…t6` / `title` / `hint` |
| 报警详情卡 | `alarm-detail` | 320×200 | `title` / `levelText` / `field1…4` / `value1…4` / `hint` / `levelColor` |
| 报警弹窗 | `alarm-dialog` | 340×220 | `title` / `message` / `point` / `detail` / `muteText` / `confirmText` / `levelColor` |
| 报警声音提示 | `alarm-sound` | 200×80 | `title` / `stateText` / `muteText` / `levelColor` |
| 报警搁置卡 | `alarm-shelve` | 300×120 | `title` / `field1` `value1` / `field2` `value2` / `restoreText` / `levelColor` |
| 报警联锁卡 | `alarm-linkage` | 320×160 | `title` / `fromTitle` `fromValue` `fromNote` / `toTitle` `toValue` `toNote` |
| 报警时间线 | `alarm-timeline` | 320×200 | `level1…4` / `item1…4` / `time1…4` |

## 配置与交互边界

- **等级是数值不是布尔**：`alarm-level-light` 的 `level` 从 0 到 4，表达式 `level >= n` 逐段点亮。
  0 或负数全灭、超过 4 全亮，夹取靠比较本身，不需要额外 `Min/Max`。
  灯柱高度固定，未点亮的段留浅灰占位，不会因为档位变化而改变布局。
- **柱高是表达式拼出来的**：`alarm-trend` 的 `:y` 与 `:height` 都写成
  `` `140 - 90 * Max(0, Min(100, v1)) / 100` ``，白名单里没有取整格式化，直接乘除即可。
  夹取必须在表达式里：`150` 停在满格 90px，负数归零，柱子不会顶出绘图区或翻到基线下方。
- **状态文案决定配色**：`alarm-table` 的最后一列按 `state1…4` 的文案分三色 ——
  「已确认」走 `accentColor`、「已恢复」走 `okColor`、其余走 `levelColor`。
  嵌套三元在模板里可以正常求值（已实测）。改文案就换色，不需要额外布尔参数。
- **列表 / 时间线的四段色各自独立**：`level1…4` 是四个 `color` 参数，四行分别引用，
  不会因为某一行改色而串到其他行。时间线四枚节点共用同一条竖轴 `x = 36`。
- **深色与投影都不用 filter**：模板不支持 `filter` / `box-shadow` / `stroke-dasharray`，
  本族用实色块与分隔线表达层次，不画阴影。
- 点击确认、静音、搁置、恢复、跳转、声音播放与报警推送全部由宿主组件或 `eventBindings` 完成；
  本插件不发请求、不持久化状态、不设定时器、不判断阈值。
- 参数名在 `:attr` 里不能加引号，统一写成裸标识符。
- 示例数据统一使用「示例 / 2# 泵出口 / 清水池 / 加药间 / 网关 / 一班」中性口径，
  不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/alarm-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/alarm-widgets/alarm-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:alarm-widgets:model
```

用例覆盖：14 个图元编码唯一且参数声明与模板参数一一对应、默认模板与静态预览逐部件一致、
实例配置不污染另一实例或定义、注册/归一化/JSON 重载后外观不变、SVG 使用真实尺寸、
等级灯柱 `level = 0…4 / -5 / 99` 的点亮段数与颜色顺序、
时段趋势 `0 / 100 / 150 / -20` 的柱高、柱底共线、宽度固定与等距、
表格状态三色互斥（全改「已确认」后红绿都不出现）、自定义未确认色生效、
列表四行四色与文字时间齐备、时间线四节点同轴且顺序正确、统计格四色对应、
报警铃未读数角标、联锁卡两栏等宽不重叠，以及「文字不越界、不互压」的布局回归
（默认值与「数值参数取 0 / 取 100」两组都跑）。

负样本已逐条验证会变红再还原：灯柱去掉 `level >= n` 门控（四段恒亮 → 灯柱用例红）、
趋势柱高去掉 `Min(100, …)`（150 画出 135px → 趋势用例红）、
表格状态色写死 `levelColor`（已确认/已恢复不再换色 → 表格用例红）、
列表圆点写死 `level1`（四行同色 → 列表用例红）、
联锁卡右栏宽度改成 100（两栏不等宽 → 联锁用例红）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「报警」分类与 14 个图元；拖入等级灯柱把 `level`
改成 0 / 2 / 4 核对点亮段数；拖入时段趋势把 `v1…v6` 全改成 0 与 100，再试 150 / -20，
核对柱高与夹取；拖入报警表格把 `state1` 依次改成「已确认」「已恢复」核对状态配色；
拖入报警列表与时间线核对四段等级色；导出 SVG 检查尺寸与文字。
