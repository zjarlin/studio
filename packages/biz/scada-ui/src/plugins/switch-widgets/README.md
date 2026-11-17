# 开关·旋钮图元插件（switch-widgets）

把拨动、方形、文字拨动、跷板、滑块、双联、旋钮、刻度旋钮、转换开关、钥匙开关、拨码开关、
带灯开关、限位开关与竖向滑块做成可直接拖入画布的图元。14 个图元全部由 `renderSymbolTemplate`
生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；插件不引用 Vue、不访问 DOM、
不读网络、不执行脚本，也不知道点位地址或控制权限。

与 `control-widgets` 里「拨动开关 / 旋钮」两枚基础件的分工：那边是通用最小件，这里是
**带档位、带刻度、带多位拨码与双联**的操作件，适合拼装就地操作面板与设备控制卡。
与 `indicator-widgets` 的分工：那边只表达灯态，这里表达**可操作的档位与开度外形**。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂。
- `index.mjs`：开关·旋钮图元的**唯一事实源**。图元编码 `SWITCH_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。极坐标取点（`polar`）、弧线（`arc`）、多档指针（`knobPointer`）与刻度线（`knobTicks`）只在建模板时算一次，模板里不出现 cos/sin。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `switch-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、四类拨动的通断双态、九档旋钮的指针唯一性与 30° 等距、转换开关三档互斥、拨码二进制取位、滑块越界夹取、双联两路独立、钥匙/限位形态、文字越界与互压。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 拨动开关 | `switch-pill` | 156×40 | `on` / `label` |
| 方形拨动 | `switch-square` | 132×40 | `on` / `label` |
| 文字拨动 | `switch-text` | 168×40 | `on` / `onText` / `offText` |
| 跷板开关 | `switch-rocker` | 68×86 | `on` / `onText` / `offText` |
| 滑块开关 | `switch-slide` | 200×44 | `percent` / `label` / `percentText` |
| 双联开关 | `switch-pair` | 200×64 | `on1` / `on2` / `name1` / `name2` |
| 旋钮 | `switch-knob` | 120×124 | `position`（1…9）/ `label` |
| 刻度旋钮 | `switch-knob-scale` | 150×156 | `position`（1…9）/ `valueText` |
| 转换开关 | `switch-selector` | 176×132 | `position`（1…3）/ `title` / `leftText` / `midText` / `rightText` |
| 钥匙开关 | `switch-key` | 96×124 | `on` / `label` / `onText` / `offText` / `okColor` |
| 拨码开关 | `switch-dip` | 152×66 | `bits`（0…15，四位二进制） |
| 带灯开关 | `switch-illuminated` | 96×96 | `on` / `label` / `onText` / `offText` / `okColor` |
| 限位开关 | `switch-limit` | 132×92 | `on` / `label` / `onText` / `offText` / `okColor` |
| 竖向滑块 | `switch-slider-vertical` | 56×164 | `percent` / `label` / `percentText` |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`；带灯、钥匙与限位另有 `okColor`。
- 通断只用布尔参数：`on`（拨动、方形、文字、跷板、钥匙、带灯、限位）、`on1` / `on2`（双联，两路独立）。
- 档位只用序号参数：`position` 在 `switch-knob` / `switch-knob-scale` 上是 1…9（-120°…+120°，每档 30°），在 `switch-selector` 上是 1…3（左/中/右）。
- 开度只用数值参数：`percent` 先经 `Max(0, Min(100, percent))` 夹取，再折算成轨道行程；`0` 与 `100` 分别停在两端，越界值不会把把手推出轨道。
- 拨码 `bits` 是四位无符号整数：第 n 位（2ⁿ 权重）为 1 时第 n 个拨柄抬起，`Int(bits / 2ⁿ) % 2 === 1` 是唯一取位写法。
- 九档指针不是「按角度旋转」：每个档位各生成一根 `v-if="position === n"` 线段，模板只保留命中档位的那根。三角函数不在表达式白名单里，任何「跟着 position 算角度」的写法都会失败并回退静态 parts。
- 模板只描述几何。点击切换、拖动滑块、旋钮选位、钥匙授权校验、限位复位与命令下发由画布 `eventBindings` 或宿主组件完成；本插件不发请求、不持久化状态、不设定时器。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`），模板里不能引用 JS 局部变量，所以圆心、半径、轨道端点都写成数值常量。
- 参数名在 `:attr` 里不能加引号（写成 `'position'` 会求值成字符串字面量），统一写成裸标识符。
- 工厂函数把布尔参数拼进三元时整体加括号：`row()` 里的 `${on} ? accentColor : '#dcdfe6'` 依赖传入的 `on1` / `on2` 变量名本身是裸标识符，不能再套引号。
- 示例数据统一使用「就地 / 远程 / 1# 泵 / 手动 / 自动」中性口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-ui/src/plugins/switch-widgets/index.mjs
node --test studio/packages/biz/scada-ui/src/plugins/switch-widgets/switch-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:switch-widgets:model
```

用例覆盖：默认模板与静态预览一致、实例配置隔离、注册归一化与 JSON 重载、SVG 使用真实尺寸、
胶囊/方形/跷板/带灯四种通断双态的配色与把手位移、九档旋钮「每档只有一根指针」且相邻档位严格差 30°、
首尾档 -120°/+120° 关于正上方对称、刻度旋钮的 1…9 数字常驻、转换开关三档文字只深当前一项且指针指向 -90°/0°/90°、
拨码在 `bits = 0/1/5/10/15` 时抬起位数与位序一一对应、滑块与竖向滑块在 `percent = 0/25/50/75/100` 单调移动并把越界值夹在两端、
双联两路各自独立、钥匙与限位开关的形态跟着自己的布尔值走，以及「文字不越界、不互压」的布局回归
（全角按 1em、半角按 0.56em 估算宽度）。

负样本已逐条验证会变红再还原：指针的 `v-if` 改成恒真（旋钮与转换开关两条用例红）、
拨码取位写死成 `Int(bits / 2)`（拨码用例红）、水平滑块去掉 `Min(100, …)` 上界（滑块用例红）、
双联第二路复用 `on1`（双联用例红）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「开关·旋钮」分类与 14 个图元；拖入旋钮、刻度旋钮与转换开关，
把 `position` 依次改成 1…9 / 1…3，确认只有一个指针且随档位顺时针转动、刻度数字不压线；拖入拨码开关把 `bits` 改成
`0/1/5/10/15` 核对四位拨柄；拖入两个滑块把 `percent` 改成 `0/50/100/150`，确认把手不越轨；导出 SVG 检查尺寸与文字。
