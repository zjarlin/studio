# 按钮图元插件（button-widgets）

把图标按钮、状态按钮、分段控件、工具条、急停、步进、下拉、复位、计数徽标，以及面板上的电源/启停/带灯/二次确认/长按/锁存等操作件做成
可直接拖入画布的小尺寸图元，共 **47 个**。全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体业务动作。

与 `control-widgets` 的分工：`control-widgets` 里的按钮是**基础三件套**（主按钮 / 危险按钮 / 按钮组），
这里是**形态补充**——把 SCADA 页面上常见的图标按钮、分段切换、工具条、急停盘、计数器、电源/启停/确认类操作件单独成图元，
可以按需挑着用，不必为了一个图标按钮拉一整块面板。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot/polar/arcPath/round2`）与 `createSymbol` 工厂。
- `../widget-test-kit.mjs`：**共享测试工具包**。`pathBox`（含圆弧采样）、`textBox`/`textBoxes`、`assertTextLayout`、`assertTextClearOfShapes`、`assertPaintResolved`；本族测试不再自带一份几何与宽度估算。
- `index.mjs`：按钮图元的**唯一事实源**。图元编码 `BUTTON_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `button-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、各图元的状态切换、几何分区与整族参数变体回归。

## 图元清单（一）基础形态 18 个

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

## 图元清单（二）面板操作件 15 个

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 电源按钮 | `button-power` | 84×92 | `on` / `onText` / `offText` / `okColor` |
| 启停按钮 | `button-start-stop` | 132×84 | `running` / `startText` / `stopText` / `okColor` / `stopColor` |
| 带灯按钮 | `button-illuminated` | 156×48 | `lit` / `label` / `lightColor` |
| 双行按钮 | `button-two-line` | 140×52 | `label` / `hint` |
| 胶囊按钮 | `button-pill` | 128×36 | `label` |
| 文字按钮 | `button-flat` | 96×32 | `label` |
| 描边按钮 | `button-outline` | 104×32 | `label` |
| 分体按钮 | `button-split` | 148×34 | `label` |
| 操作卡片按钮 | `button-action-tile` | 168×84 | `label` / `hint` |
| 二次确认按钮 | `button-confirm` | 188×40 | `confirming` / `label` / `confirmText` / `cancelText` / `stopColor` |
| 禁用按钮 | `button-disabled` | 104×32 | `label` |
| 图标按钮组 | `button-icon-cluster` | 184×44 | `stopColor` |
| 长按确认按钮 | `button-hold` | 136×38 | `percent` / `label` / `okColor` |
| 返回按钮 | `button-back` | 104×32 | `label` |
| 关闭按钮 | `button-close` | 34×34 | — |

## 图元清单（三）命令与图标 14 个

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 图标堆叠按钮 | `button-icon-stack` | 76×66 | `label` |
| 上下步进按钮 | `button-spin` | 44×72 | `value` |
| 播放控制组 | `button-media` | 132×40 | — |
| 刷新按钮 | `button-refresh` | 100×32 | `label` |
| 三态切换按钮 | `button-three-state` | 216×40 | `seg1`…`seg3` / `active` |
| 虚线新增按钮 | `button-dashed-add` | 168×44 | `label` |
| 保持按钮 | `button-latch` | 124×44 | `locked` / `label` |
| 命令按钮 | `button-command` | 168×40 | `label` |
| 双联切换按钮 | `button-toggle-pair` | 164×36 | `remote` / `localText` / `remoteText` |
| 打印按钮 | `button-print` | 104×32 | `label` |
| 导出按钮 | `button-export` | 104×32 | `label` |
| 全屏按钮 | `button-fullscreen` | 40×40 | — |
| 报警确认按钮 | `button-ack` | 152×40 | `label` / `countText` / `warnColor` / `stopColor` |
| 递交按钮 | `button-submit` | 132×40 | `submitted` / `label` / `doneText` / `okColor` |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`；专用色另有 `okColor`、`warnColor`、`stopColor`、`lightColor`，都可在属性面板改。
- 双态类只看布尔参数：`button-toggle` 的 `pressed`、`button-checkbox` 的 `checked`、`button-latch` 的 `locked`、`button-illuminated` 的 `lit`、`button-submit` 的 `submitted`、`button-power` 的 `on`、`button-start-stop` 的 `running`、`button-toggle-pair` 的 `remote`、`button-confirm` 的 `confirming`。
- **启停按钮同一时刻只有一枚可点**：停机时启动键实心绿、停止键退浅灰；运行中停止键实心红、启动键退灰。不要改成两枚都亮——面板上一眼要能看出「现在该按哪个」。
- **长按确认的 `percent` 夹在 0…100**：进度条宽度是 `134 × Max(0, Min(100, percent)) / 100`，0 时宽度为 0 不留残影，越界值只夹取不会画出按钮外。
- **三态切换三段严格等分**：内框 212 三等分（不是手写 70），实心块与底部指示条共用同一条 `v-if`，越界 `active` 等于无高亮，不会残留上一段。
- **虚线框是短线段拼的**：模板没有 `stroke-dasharray`，`button-dashed-add` 的边框由 6px 实线 + 5px 间隔的短线组成，别改回虚线属性（会被白名单直接丢掉）。
- 带灯按钮的罩体就是灯罩：点亮时整块变灯色、灯珠成白色透镜，熄灭时罩体回背景色、灯珠退成灰。
  灯珠必须画在罩体内部（x 130 / r 10，罩体到 155），画到罩体外面会被读成两枚独立图元。
- **二次确认只是显示态**：`confirming` 控制「单段文案 / 确认+取消两段」，真正确认、超时回退与命令下发由宿主或 `eventBindings` 负责；插件不记状态。
- 电源符号的缺口朝上：弧从 -26° 逆时针绕到 +26°（`sweep=0`），写 `sweep=1` 会从缺口上方穿出去（包围盒 minY 变负）；竖线只穿过缺口，不顶到弧线。
- 模板只描述几何。点击、长按进度、加载态切换、打印/导出/全屏、启停与断路器等命令下发由画布 `eventBindings`、`runtime.value` 或宿主组件完成；本插件不发请求、不持久化状态。
- 图标类图元在 16px 高度上容易糊成一笔：播放控制组的「上一 / 下一」是把竖线与三角分开画（竖线压到三角上就成了乱码），
  刷新是圆弧 + 实心箭头，复位是「起点竖线 + 左箭头」——两者不能都画成旋转箭头，否则图库里分不出哪个是复位。
- 分体按钮用「留缝」区分联动的下拉按钮：主段 2…102、箭头段 106…146，两块独立底板；下拉按钮则是一整块 + 内部竖线。
- 加载按钮的「转圈」用三段圆弧拼出断口感；参数名在 `:attr` 里不能加引号（写成 `'textColor'` 会求值成字符串字面量，渲染出非法颜色），统一写裸标识符。
- 强调色/危险色实心底上不写 `textColor` 深灰字：默认 `textColor` 是 `#303133`，落在 `#2f7cf6`、`#e74c3c`、`#18a058` 上等于看不见，这类图元一律用白色文字。
- 示例数据统一使用「示例 / 1# 泵 / 进水 / 一班 / 值班员」口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/button-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/button-widgets/button-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:button-widgets:model
```

用例覆盖（18 条）：

1. 47 个编码唯一、分类/端口/参数声明齐备，`template.parameters.length === properties.length`；
2. 默认模板与静态 `parts` 完全一致，实例覆盖不污染另一实例或定义；
3. 注册、归一化、JSON 重载后外观不变，SVG 用真实尺寸（40×40 / 320×38）；
4. 双态按钮与复选按钮的底色/文字随布尔切换，未选中不残留对勾；
5. 分段按钮 `active=1/2/3` 只有一块实心底且与文字同段，工具条七格里每格有且只有一枚图标；
6. 步进按钮三分区不重叠不越界，计数数字落在气泡内；
7. 电源按钮通断两态只换底色与文案，电源弧永远不穿出圆盘；
8. 启停按钮任一状态下只有一枚实心（运行中为「停止」）；
9. 带灯按钮整块罩体随灯色点亮，灯珠落在罩体内（不会漂到按钮外）、熄灭态不留亮色、文字不被灯珠压住；
10. 长按进度条宽度线性且被夹在 0…100；
11. 三态切换实心块与指示条同段、三段等宽且首尾相接，越界序号无高亮；
12. 双联切换只有一枚实心、文字配色跟随，递交按钮两态只换底色与文案；
13. 保持按钮锁梁在锁定态合上、解锁态留缺口（包围盒相同，按路径尾巴判）；
14. 二次确认切段后文字换位、分隔线出现、取消文案保持白色且不贴边；
15. 图标按钮组四格各一枚图标且不串格、不串色，虚线框全部由横/竖短线拼成；
16. 播放控制组的「上一 / 下一」竖线与三角分居两侧不叠、刷新是弧 + 实心箭头、复位是竖线 + 左箭头且不含任何弧（图库里三者不能读成同一枚）；
17. **整族参数变体回归**：每个图元的布尔取反、数值 100 / -20 / 9、以及「全部取反 + 数值取中」组合都要求值成功，并过文字布局、文字压图形、颜色合法性三道检查；
18. 默认布局不留文字越界、文字互压或标签压住图形。

负样本（每条都实测会让对应用例变红，改回后 `diff` 一致）：

| 注入 | 期望红在 |
|---|---|
| 电源弧 `sweep=1` | 7 号：弧跑出圆盘 |
| 长按宽度去掉 `Max(0, Min(100, …))` | 10 号：越界 percent 画到按钮外 |
| 三态 `active` 判断写死第一段 | 11 号：第 2/3 段无高亮 |
| 二次确认取消文字改回 `textColor` | 14 号：红底深灰字 |
| 保持按钮锁梁恒闭合（`v-if="!locked"` 也落右腿） | 13 号：解锁态缺缺口 |
| 启停两枚都亮 | 8 号：实心数量为 2 |
| 带灯按钮灯珠挪到 `cx=148`（罩体外） | 9 号：灯珠越出罩体 |
| 播放控制「上一」竖线挪到 x=28（压在三角上） | 16 号：竖线压到三角 |
| 复位按钮改回旋转弧 | 16 号：复位不该出现圆弧 |

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收（10 步）：

1. 打开画面工作台图库，确认「按钮」分类下有 **47** 个图元，滚到底能看到「递交按钮」；
2. 拖入双态按钮，切换 `pressed`：底色、圆点、文字三处同步；
3. 拖入分段按钮与三态切换按钮，`active` 依次改 1/2/3，确认同一时刻只有一段实心，三态按钮三段等宽且底部指示条跟着走；
4. 拖入电源按钮，切换 `on`：圆盘在绿/深灰之间换，电源弧始终留在盘内；
5. 拖入启停按钮，切换 `running`：确认只有一枚实心（停机时上、运行中下）；
6. 拖入长按确认按钮，`percent` 改 0 / 50 / 100 / 150，进度条 0 时消失、50 时半长、越界不越出按钮；
7. 拖入二次确认按钮，切换 `confirming`：单段文案变两段，取消文字在红底上仍是白色；
8. 拖入保持按钮，切换 `locked`：锁梁合上/开口，底板在强调色与白底之间换；
9. 拖入图标按钮组与虚线新增按钮，确认四格各有图标、虚线框是短线拼的（不是实线）；
10. 导出 SVG 检查尺寸与文字未丢：应看到与图元 `width×height` 一致的 `viewBox`，且没有 `undefined` / `NaN`。
