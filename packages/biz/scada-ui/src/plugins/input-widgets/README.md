# 输入控件插件（input-widgets）

把文本框、下拉、单选复选、滑块、日期时间、标签与上传框做成可直接拖入画布的输入类图元。
16 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体业务接口。

与 `form-widgets`（运行态 `dynamic-form`，值存 `formStore`、结构是 form-create 规则）的分工：
这里是**设计态的输入控件外观**，用来拼装参数面板、查询栏、设置页这类界面；
需要「用户真的能输入并提交」时，用 `dynamic-form` 或宿主自己的表单组件。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂。
- `index.mjs`：输入控件的**唯一事实源**。图元编码 `INPUT_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `input-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、勾选/开关/下拉/单选状态、滑块收敛、文字越界与互压。

## 图元清单

| 图元 | 编码 | 尺寸 | 用途 |
|---|---|---|---|
| 文本输入 | `input-text` | 260×58 | 字段名 + 单行输入框 + 显示值 |
| 多行文本 | `input-textarea` | 300×110 | 两行正文 + 右下角字数统计 |
| 数字步进 | `input-number` | 200×58 | 减/加按钮夹住读数 |
| 下拉选择 | `input-select` | 240×58 | 折叠态触发器 + 向下箭头 |
| 下拉展开 | `input-select-list` | 260×124 | 触发器 + 三项候选，选中项高亮 |
| 单选组 | `input-radio-group` | 300×62 | 三枚单选圆点，选中项圆环高亮并填内点 |
| 复选组 | `input-checkbox-group` | 300×86 | 2×2 方框，勾选态强调色底 + 白色对勾 |
| 开关行 | `input-switch-row` | 300×48 | 说明文字 + 胶囊开关，手柄随状态移动 |
| 滑块行 | `input-slider-row` | 300×70 | 轨道 + 进度 + 手柄 + 当前值，进度按 0–100 收敛 |
| 搜索框 | `input-search` | 260×40 | 胶囊底 + 放大镜 + 占位提示 |
| 日期选择 | `input-date` | 200×58 | 输入框 + 日历图标 |
| 时间选择 | `input-time` | 200×58 | 输入框 + 表盘图标 |
| 密码框 | `input-password` | 260×58 | 等距圆点 + 眼睛图标 |
| 标签输入 | `input-tags` | 300×62 | 三枚已选标签 + 添加入口 |
| 上传框 | `input-upload` | 300×100 | 虚线框（用短线段拼）+ 上传图标 + 两行说明 |
| 表单行 | `input-form-row` | 320×44 | 参数名 / 值 / 单位三列，可逐行堆叠 |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`。
- 状态参数按图元命名：`check1`…`check4`（复选）、`switchOn`（开关）、`selected`（下拉选中项序号）、`radio`（单选选中项序号）、`percent`（滑块百分比）。
- 模板只描述几何。用户真实输入、校验、提交与取数由画布 `eventBindings` 或宿主表单承担；本插件不发请求、不持久化任何输入。
- 模板没有 `stroke-dasharray`，上传框的四边虚线由短线段循环拼出，所以那一个图元的 `parts` 数量偏多（66 段），属于预期。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`），且模板里不能引用 JS 局部变量：
  滑块宽度必须写成 `:width="240 * Max(0, Min(100, percent)) / 100"` 的绑定属性；写成静态属性会被当成字符串，宽度恒为 0。
- 示例数据统一使用「示例 / Demo」口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-ui/src/plugins/input-widgets/index.mjs
node --test studio/packages/biz/scada-ui/src/plugins/input-widgets/input-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:input-widgets:model
```

用例覆盖默认模板与静态预览一致、实例配置隔离、注册归一化、SVG 尺寸、复选/开关/下拉/单选的状态切换、
滑块越界收敛（`-40 → 0%`、`260 → 100%`）、以及「文字不越界、不互压」的布局回归（全角按 1em、半角按 0.56em 估算宽度）。

`parts` 里的矩形与圆会被规范化成 `path` 的 `d`，测试用 `pathBox()` 按 SVG 命令走一遍求包围盒；
直接抓 `d` 里的所有数字会把圆弧的 `large-arc`/`sweep` 标志位（0/1）算进坐标，得到假结论。

已做过的负样本核对（每条都确认能让用例变红，再还原）：

| 注入的缺陷 | 变红的用例 |
|---|---|
| 滑块去掉 `Max(0, Min(100, …))` 收敛 | 滑块进度按 0–100 收敛 |
| 搜索框占位文字右移出框 | 默认布局不留文字越界 |
| 复选未勾选态也用强调色 | 复选与开关跟随布尔 |
| 单选内点去掉 `v-if` 常显 | 复选与开关跟随布尔 |

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「输入」分类与 16 个图元；拖入文本输入、下拉展开、复选组与滑块行，
修改 `value` / `selected` / `check1` / `percent` 后画布实时更新；导出 SVG 检查尺寸、文字与状态色。
