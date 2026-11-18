# 导航图元插件（nav-widgets）

把侧边导航、顶部菜单、面包屑、树、步骤条、页签、分页、底部标签栏、下拉菜单、页面标题栏、
图标导轨、快捷宫格、折叠菜单与锚点索引做成可直接拖入画布的小尺寸图元。
14 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体路由或业务接口。

与 `page-widgets`（整页布局壳：查询栏、表格、左树右表）的分工：这里是**可独立摆放的导航零件**，
适合拼装配电柜导航条、报警站页面骨架或大屏左侧菜单；真正的路由跳转不在这里。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂。
- `index.mjs`：导航图元的**唯一事实源**。图元编码 `NAV_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `nav-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、当前项唯一高亮、步骤条完成/当前/未开始三态、分页按钮不压字、锚点竖条与圆点对齐、文字越界与互压。

## 图元清单

| 图元 | 编码 | 尺寸 | 主要参数（通用配色之外） |
|---|---|---|---|
| 侧边导航 | `nav-sidebar` | 200×280 | `title` / `item1`…`item5` / `active` / `footText` |
| 顶部菜单 | `nav-top-menu` | 420×48 | `title` / `menu1`…`menu4` / `active` |
| 面包屑 | `nav-breadcrumb` | 380×36 | `rootText` / `parentText` / `currentText` / `countText` |
| 树形导航 | `nav-tree` | 240×220 | `title` / `group1`…`group3` / `child1`…`child3` / `current` |
| 步骤导航 | `nav-steps` | 420×72 | `step1`…`step4` / `current` |
| 标签页组 | `nav-tab-group` | 420×44 | `tab1`…`tab4` / `active` |
| 分页导航 | `nav-pagination` | 340×40 | `prevText` / `nextText` / `totalText` / `page` |
| 底部标签栏 | `nav-bottom-bar` | 360×64 | `item1`…`item4` / `active` |
| 下拉菜单 | `nav-dropdown` | 200×180 | `triggerText` / `menu1`…`menu4` / `selected` |
| 页面标题栏 | `nav-page-header` | 400×64 | `title` / `subtitle` / `secondaryText` / `primaryText` |
| 图标导轨 | `nav-icon-rail` | 72×280 | `active` |
| 快捷入口 | `nav-quick-grid` | 320×180 | `title` / `item1`…`item6` / `count1`…`count6` |
| 折叠菜单 | `nav-collapse-menu` | 220×160 | `group1`…`group3` / `child1` / `child2` |
| 锚点索引 | `nav-anchor` | 160×200 | `title` / `item1`…`item5` / `active` |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`。
- 「当前项」只由序号参数决定：`active`（侧栏 / 顶栏 / 标签页 / 底部栏 / 图标导轨 / 快捷宫格 / 锚点）、`current`（树 / 步骤）、`selected`（下拉菜单）、`page`（分页）。序号从 1 开始，模板按 `序号 === 第 n 项` 单选高亮，越界序号等于「无高亮」，不会画出第二块底色。
- 步骤导航三态：`current > n` 为已完成（实心圆 + 白色对勾），`current === n` 为当前（实心圆 + 白色序号），其余为未开始（空心圆 + 灰字）；连接线按 `current >= n - 1` 变强调色。
- 模板只描述几何。点击跳转、展开收起、菜单选中后的路由变化由画布 `eventBindings` 或宿主路由完成；本插件不发请求、不持久化状态。
- 表达式只能用白名单函数（`Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`），模板里也不能引用 JS 局部变量，所以列宽、行高、格中心都写成数值常量。
- 参数名在 `:attr` 里不能加引号（写成 `'textColor'` 会求值成字符串字面量，渲染出非法颜色），统一写成裸标识符 `textColor`。
- 示例数据统一使用「示例 / Demo / 示例站点 / 1# 泵房」口径，不包含具体客户、厂区或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/nav-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/nav-widgets/nav-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:nav-widgets:model
```

用例覆盖：默认模板与静态预览一致、实例配置隔离、注册归一化与 JSON 重载、SVG 使用真实尺寸、
「当前项唯一高亮」（侧栏 / 顶栏 / 标签页 / 底部栏 / 图标导轨 / 快捷宫格 / 锚点逐项检查）、
步骤条三态与连接线、树形导航高亮行与子项纵向居中、分页「上/下一页」文字不压箭头、
锚点左侧竖条与圆点纵向居中一致，以及「文字不越界、不互压」的布局回归（全角按 1em、半角按 0.56em 估算宽度）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认出现「导航」分类与 14 个图元；拖入侧边导航与步骤导航，
把 `active` / `current` 改成 1…5，确认高亮块跟着移动且始终只有一块；导出 SVG 检查尺寸、文字与强调色。
