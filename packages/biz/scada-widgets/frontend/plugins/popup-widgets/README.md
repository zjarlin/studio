# 弹窗图元插件（popup-widgets）

把确认框、提示框、表单弹窗、输入弹窗、步骤弹窗、左右抽屉、气泡确认、轻提示、通知卡片、
气泡提示、右键菜单、全屏加载遮罩与浮动小窗做成可直接拖入画布的图元。14 个图元的几何全部由
`renderSymbolTemplate` 求值，**步骤圆点、抽屉/菜单高亮项、进度条宽度都随参数实时变化**，
不是画死的示意图。插件不引用 Vue、不访问 DOM、不读网络、不执行脚本。

与 `control-widgets` 里那枚基础对话框的分工：那边是「标题 + 正文 + 两个按钮」的最小骨架，
这里补齐了**表单、向导、抽屉、气泡、通知、遮罩**这些成套形态，并且带状态参数
（`current` 步骤、`active` 高亮项、`percent` 进度）。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器、通用配色 `common`、几何元素工具
  (`rect/line/path/label/dot`)、角度几何 (`polar/arcPath`) 与 `createSymbol` 工厂。
- `index.mjs`：弹窗图元的**唯一事实源**。图元编码 `POPUP_WIDGET_CODES`、属性声明、模板源码与
  默认参数都在这里。两个局部装饰器：`shadow()` 生成右下错位的浅灰投影块（模板不支持
  `filter`/`box-shadow`），`closeIcon()` 生成右上角关闭叉（左右抽屉镜像复用）。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明。
- `popup-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、
  步骤点亮数、抽屉/菜单高亮唯一且对齐、进度条换算与夹取、遮罩覆盖与半透明、
  浮层尖角朝向、文字越界与互压。
- 测试几何复用 `../widget-test-kit.mjs`（`boxOf/pathBox/assertTextLayout`），
  该文件只被 `*.test.mjs` 引用，不进生产打包。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 确认弹窗 | `popup-confirm` | 320×200 | `title` / `message` / `hint` / `cancelText` / `confirmText` / `levelColor` |
| 提示弹窗 | `popup-alert` | 300×186 | `title` / `message` / `confirmText` / `levelColor`（圆环 + 对勾） |
| 表单弹窗 | `popup-form` | 380×300 | `title` / `label1…4` / `value1…4` / `hint` / `resetText` / `submitText` |
| 输入弹窗 | `popup-prompt` | 340×220 | `title` / `message` / `line1` `line2` / `countText` / `cancelText` / `confirmText` |
| 步骤弹窗 | `popup-step` | 380×310 | `title` / `step1…3` / `current`（1…3）/ `line1` `line2` / `hint` / `prevText` / `nextText` |
| 右侧抽屉 | `popup-drawer` | 360×400 | `title` / `subtitle` / `name1…3` / `value1…3` / `hint` / `cancelText` / `confirmText` |
| 左侧抽屉 | `popup-drawer-left` | 320×400 | `title` / `item1…5` / `active`（1…5）/ `hint` / `footerText` / `markerColor` |
| 气泡确认 | `popup-popconfirm` | 236×126 | `title` / `message` / `cancelText` / `confirmText`（带下尖角） |
| 轻提示 | `popup-toast` | 260×44 | `text` / `levelColor` |
| 通知卡片 | `popup-notification` | 320×104 | `title` / `message` / `time` / `action1` `action2` / `levelColor` |
| 气泡提示 | `popup-tooltip` | 168×60 | `text`（深色块 + 下尖角） |
| 右键菜单 | `popup-context-menu` | 180×176 | `item1…5` / `key1…5` / `active`（1…5） |
| 加载遮罩 | `popup-mask` | 400×240 | `text` / `hint`（页面骨架 + 半透明遮罩 + 居中加载卡） |
| 浮动小窗 | `popup-float` | 300×190 | `title` / `line1` `line2` / `valueText` / `statusText` / `confirmText` / `percent`（0…100）/ `levelColor` |

## 配置与交互边界

- **半透明遮罩只能靠 `rgba()`**：模板属性白名单里没有 `fill-opacity`，`paint()` 的字面量正则
  显式允许 `rgba(...)`。遮罩层是一块 400×240 全幅的 `rgba(15,23,42,0.42)`，下面先画一层页面骨架
  （顶栏、三张卡片、一张宽表），所以视觉上是「盖住而不是替换」。把颜色改成不透明深色，
  骨架就再也透不出来 —— 这条已进负样本。
- **状态参数不做隐藏式 `v-if`**：`current`、`active` 只切换「已点亮 / 高亮」的样式，
  图元本身始终是完整的 3 个圆点 / 5 行菜单。整块显隐（关闭、切页签）交给节点可见性与
  `eventBindings`，模板不写 `v-if` 外层门控，否则求值为空会被内核判失败并回退静态 parts。
- **进度条宽度是表达式拼接**：`252 * Max(0, Min(100, percent)) / 100`，白名单里没有取整格式化，
  直接写乘除即可；夹取必须在表达式里，`150` 会停在满格 252、`-20` 会归零。
- **高亮块用 `v-if="active === n"`**：左侧抽屉与右键菜单各自只有一块 `#eef4ff` 底块，
  文字前景色用 `active === n ? accentColor : textColor` 三元切换。写死成 `n === 1`
  会让高亮块和文字错行 —— 这条已进负样本。
- **投影与关闭叉是拼接出来的**：`shadow()` 是往右下错 2–3px 的浅灰圆角块，`closeIcon()` 是
  两条对角线；模板不支持 `filter` / `box-shadow`，也不支持 `<g transform>`。
- **加载弧是 300°**：`arcPath(200, 108, 15, -60, 240)` 从右下缺口的 −60° 顺时针到 240°，
  跨过 180° 所以 `large-arc=1`。整圆看起来像表盘，一小段看起来像指针，都不是「加载中」。
- 点击、提交、校验、抽屉滑入滑出、Toast 自动消失、焦点捕获与关闭动画全部由宿主组件或
  `eventBindings` 完成；本插件不发请求、不持久化状态、不设定时器。
- 参数名在 `:attr` 里不能加引号，统一写成裸标识符。
- 示例数据统一使用「示例 / 1# 示例设备 / 进水 / 出水 / 一班 / 二班」中性口径，
  不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/popup-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/popup-widgets/popup-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:popup-widgets:model
```

用例覆盖：14 个图元编码唯一且参数声明与模板参数一一对应、默认模板与静态预览逐部件一致、
实例配置不污染另一实例或定义、注册/归一化/JSON 重载后外观不变、SVG 使用真实尺寸、
步骤弹窗 `current = 1/2/3` 的实底圆与描边圆数量互补且点亮顺序从左到右、越界值停在两端、
左侧抽屉 `active = 1…5` 恰好一块高亮底且包围盒包住对应菜单文字、前景色只换当前项、
`markerColor` 改色生效、右键菜单同理且五条快捷键互不相同、
浮动小窗 `percent = 0/50/100/150/-20` 的进度条宽度为 `0/126/252/252/0` 且左端固定、
遮罩层恰好一块 `rgba` 覆盖整幅 400×240、骨架与加载卡在遮罩之上、加载弧 `large-arc=1`、
深色浮层（轻提示 / 气泡提示 / 气泡确认）尖角贴住主体且不越出图元，以及
「文字不越界、不互压」的布局回归（默认值与「数值参数取 0 / 取 100」两组都跑）。

负样本已逐条验证会变红再还原：步骤圆点去掉 `v-if`（三圆常显 → 步骤用例红）、
左侧抽屉高亮写死 `n === 1`（`active=2` 高亮块错行 → 抽屉用例红）、
浮动小窗进度去掉 `Min(100, …)`（150% 变成 378px → 进度用例红）、
遮罩 `rgba` 改成不透明 `#0f172a`（找不到半透明层 → 遮罩用例红）、
右键菜单快捷键写死成 `{{key1}}`（快捷键列只剩一条 → 菜单用例红）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「弹窗」分类与 14 个图元；拖入步骤弹窗把 `current`
改成 1 / 2 / 3 核对点亮圆数；拖入左侧抽屉把 `active` 改到 5 核对高亮块跟着走、
把 `markerColor` 改成别的颜色核对圆点换色；拖入右键菜单把 `active` 改到 1 核对高亮；
拖入加载遮罩确认底下的页面骨架能透过遮罩看到；拖入浮动小窗把 `percent` 改成
`0/50/100/150` 核对进度条停位；导出 SVG 检查尺寸与文字。
