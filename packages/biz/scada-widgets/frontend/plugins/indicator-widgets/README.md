# 指示灯图元插件（indicator-widgets）

把单灯、方形灯、带标签灯、三色塔灯、迷你塔灯、六路指示灯面板、闪烁指示、状态胶囊、阀位指示、
运行停止牌、声光报警器、分段光带、状态矩阵与圆点状态，以及环形灯、双色灯、三灯横排、状态标签、
计数灯牌、门磁、信号强度、电量、步骤点灯、状态图例、风机运行灯、区域状态卡做成可直接拖入画布的图元。
26 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不知道点位地址或报警等级。

与 `control-widgets` 里「指示灯 / 灯板」两枚基础件的分工：那边是通用最小件，
这里是**成组、成排、带语义的状态位**（塔灯、阀位、运行停止牌、光带、矩阵、信号/电量/步骤），适合拼装设备状态栏与站点总览。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`、极坐标 `polar/arcPath/wedgePath`）与 `createSymbol` 工厂。
- `index.mjs`：指示灯图元的**唯一事实源**。图元编码 `INDICATOR_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `indicator-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、灯态各自独立、互斥双态、分区/档位计数与越界夹取、门扇与把手联动、图例四色、文字越界与互压。

## 图元清单

### 基础灯位（14）

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 圆形指示灯 | `light-round` | 72×72 | `lit` / `lightColor` / `label` |
| 方形指示灯 | `light-square` | 72×72 | `lit` / `lightColor` / `label` |
| 带标签指示灯 | `light-labeled` | 132×48 | `lit` / `lightColor` / `label` |
| 三色塔灯 | `light-tower` | 80×180 | `red` / `amber` / `green` / `stopColor` / `warnColor` / `okColor` |
| 迷你塔灯 | `light-tower-mini` | 52×130 | 同三色塔灯 |
| 指示灯面板 | `light-panel` | 280×140 | `title` / `name1`…`name6` / `lit1`…`lit6` / `lightColor1`…`lightColor6` |
| 闪烁指示 | `light-flash` | 88×88 | `lit` / `lightColor` / `label` |
| 状态胶囊 | `light-pill` | 120×28 | `lightColor` / `label` |
| 阀位指示 | `light-valve` | 132×96 | `open` / `title` / `openText` / `closeText` / `okColor` / `stopColor` |
| 运行停止牌 | `light-run-stop` | 168×64 | `running` / `onText` / `offText` / `okColor` / `stopColor` |
| 声光报警器 | `light-buzzer` | 96×96 | `lit` / `stopColor` / `label` |
| 光带指示 | `light-strip` | 260×28 | `level` / `okColor` / `warnColor` / `stopColor` |
| 状态矩阵 | `light-matrix` | 268×150 | `title` / `level` / `lightColor` |
| 圆点状态 | `light-dot` | 150×24 | `lit` / `lightColor` / `label` / `valueText` |

### 状态语义灯（12）

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 环形指示灯 | `light-ring` | 96×96 | `lit` / `lightColor` / `centerText` / `label` |
| 双色指示灯 | `light-dual` | 148×64 | `open` / `onText` / `offText` / `okColor` / `stopColor` |
| 三灯横排 | `light-trio` | 168×44 | `lit1`…`lit3` / `lightColor1`…`lightColor3` / `cap1`…`cap3` |
| 状态标签 | `light-tag` | 104×26 | `lit` / `lightColor` / `label` |
| 计数灯牌 | `light-count` | 76×76 | `lit` / `lightColor` / `count` / `label` |
| 门磁状态 | `light-door` | 88×88 | `open` / `lightColor` / `label` |
| 信号强度 | `light-signal` | 92×68 | `level`（0…4）/ `lightColor` / `label` |
| 电量指示 | `light-battery` | 132×48 | `percent`（0…100）/ `lightColor` / `label` |
| 步骤点灯 | `light-steps` | 208×40 | `step`（1…5）/ `lightColor` |
| 状态图例 | `light-legend` | 268×32 | `item1`…`item4` / `legend1`…`legend4` |
| 风机运行灯 | `light-fan` | 92×92 | `running` / `lightColor` / `label` |
| 区域状态卡 | `light-zone` | 240×104 | `title` / `zone1`…`zone3` / `state1`…`state3` / `lit1`…`lit3` / `lightColor` |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`；灯色另有 `lightColor` / `okColor` / `warnColor` / `stopColor`，都可在属性面板改。
- 灯态只由布尔参数决定：`lit`（单灯、方形、带标签、闪烁、声光、圆点、环形、状态标签、计数灯牌）、`open`（阀位、双色、门磁）、`running`（运行停止牌、风机）、`red` / `amber` / `green`（塔灯逐盏独立）、`lit1…lit6`（面板）、`lit1…lit3`（三灯横排、区域状态卡）。
- 序号/百分比参数一律**先 `Round()` 再夹取**：光带 `level` 1…10（前 5 格绿、6–8 格黄、9–10 格红）、状态矩阵 `level` 1…20、信号强度 `level` 0…4、电量 `percent` 0…100、步骤 `step` 1…5、计数角标 `count` 0…99。不取整会出现「传入 2.6 却没有任何一格点亮」；不夹取会在越界时画出额外格或直接丢光。
- 光带/矩阵/信号/电量/步骤的「点亮格数」都等于夹取后的档位，测试逐档断言过 0 / 边界 / 越界三端。
- 门磁的门扇宽度与把手位置由 `open` 联动：开门时门扇收成 14px 窄条、把手跟着左移到门扇边缘，**不是**只换颜色；宽度与把手在建模板时算成常量，模板里只留三元表达式。
- 风机三片扇叶的顶点在 JS 里按 0°/120°/240° 算成常量路径（表达式白名单没有 `cos/sin`），模板只留运行/停机的颜色差。
- 灯珠是两笔：外层灯壳（`fill` 与 `stroke` 同为灯色）+ 白色内芯。测试里判定「点亮」要按「同色同时进了 fill 与 stroke」，不要按同色笔数等于 2 来断言。
- 灭态统一回落 `#eef0f3` 底色 + `#c8c9cc` 描边，避免「没点亮」看起来像另一个色号。
- 模板只描述几何。闪烁频率、声音、点击复位、真实电量/信号读数由画布 `eventBindings`、宿主 `runtime.value` 或宿主组件完成；本插件不发请求、不持久化状态、不设定时器。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`），模板里不能引用 JS 局部变量，所以灯心、灯间距、格宽、扇叶顶点都写成数值常量。
- 参数名在 `:attr` 里不能加引号（写成 `'lightColor'` 会求值成字符串字面量，渲染出非法颜色），统一写成裸标识符 `lightColor`。
- `label(x, y, content, …)` 的 `content` 默认按**静态文本**处理：要让它求值必须自己带双花括号，写成 `` label(60, 19, `{{count}}`, '#ffffff', 9) ``；只写 `` `count` `` 会把参数名原样画到图上。计数/百分比这类文字最容易踩这条。
- `lamp()` 这类工厂把 `on` 拼进三元时必须整体加括号 `(${on}) ? A : B`：`open ? false : true` 不加括号会按 `?:` 右结合重新分组，第二盏灯直接不出现。这条已由阀位/塔灯/双色灯用例覆盖。
- 示例数据统一使用「示例 / 1# 泵 / 进水 / 出水 / 加药 / 回流 / 补水 / 排泥 / 一班 / 二班 / 三班 / 手动 / 自动 / 运行 / 停机 / 检修」中性口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/indicator-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/indicator-widgets/indicator-widgets.test.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/widget-contract.test.mjs
# 在 ui/ 下等价入口
npm run test:indicator-widgets:model
npm run test:widget-contract:model
```

用例覆盖：默认模板与静态预览一致、实例配置隔离、注册归一化与 JSON 重载、26 个图元 SVG 使用真实尺寸、
「灯态按各自布尔值独立」（塔灯只开黄灯时红/绿保持灰底且只有一颗白色内芯、全亮时不留灰底）、
阀位/运行停止牌/双色灯互斥双态、光带按 5/3/2 分区计数且 10 格满格、矩阵越界收敛、
六路面板每路用自己的颜色与名称、环形灯灭态环心文字回落辅助色、三灯横排三路各自独立、
状态标签与计数灯牌灭态回落灰且角标夹在 0…99、门磁门扇宽度与把手随 `open` 联动、
信号 0/2/4/9/-1/2.6 与电量 0/24/26/75/100/150/-30 的档位夹取、步骤 0/1/3/5/9/2.6 的点亮数与连接线数一致、
图例四组各用 `legend1…4`、区域状态卡第三行可独立熄灭、风机三片扇叶与状态灯同时跟随 `running`，
以及「26 个图元默认外观 + 数值 0/100 两轮」的文字不越界、不互压（全角按 1em、半角按 0.56em 估算宽度）。

负样本曾逐条注入并确认变红（每次注入后都还原 26 项版本）：
信号强度去掉夹取、电量门槛写死 50、步骤去掉夹取下限、门扇宽度写死、双色灯两盏同时亮、
计数角标不夹取、区域状态卡第三行恒亮、图例四组共用 `legend1`、三灯横排共用 `lightColor1`、
环形灯灭态环心仍用灯色 —— 10 条均精准命中对应用例，其余用例保持绿。

另有一条**真实缺陷**在收尾时被 `../widget-contract.test.mjs` 抓到：三灯横排的说明色写成了
`` `${lit} ? 'textColor' : 'mutedColor'` ``（带引号），求值后 `fill` 是字符串 `textColor` 而不是参数值，
浏览器会把整条文字填充丢掉。**颜色表达式里的参数名一律不加引号**；跨族契约测试会在任意数值档位下
逐个 `fill`/`stroke` 校验「必须是 `#hex` / `rgb()` / `rgba()` / `none` / `transparent`」。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「指示灯」分类与 26 个图元；拖入三色塔灯、双色灯、信号强度、
电量指示、步骤点灯与门磁，逐盏切换布尔/序号/百分比参数，确认灯位、格数、门扇与把手同步且不留残影；
导出 SVG 检查尺寸、灯色与文字是否与属性面板一致。
