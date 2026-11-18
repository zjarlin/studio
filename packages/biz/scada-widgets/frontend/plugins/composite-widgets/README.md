# 组合控件插件（composite-widgets）

把设备面板、数据表格、启动条件、事件时间轴等「一整块页面内容」做成可直接拖入画布的组态图元。
26 个图元全部由 `renderSymbolTemplate` 生成静态 `parts`，画布、缩略图与 SVG 导出共用同一份几何；
插件不引用 Vue、不访问 DOM、不读网络、不执行脚本，也不认识具体业务接口。

## 文件职责

- `../widget-kit.mjs`：**共享模板图元工具包**。属性构造器（`text/color/boolean/number`）、通用配色 `common`、几何元素工具（`rect/line/path/label/dot`）与 `createSymbol` 工厂都在这里，供组合控件与后续模板图元族复用。
- `index.mjs`：组合控件的**唯一事实源**。图元编码 `COMPOSITE_WIDGET_CODES`、属性声明、模板源码与默认参数都在这里；节点 `config` 覆盖默认值后重新求值。
- `index.d.mts`：给 `symbol-plugins.ts` 提供 `.mjs` 的类型声明，避免 TS 把导入当成 `any` 或无声明模块。
- `composite-widgets.test.mjs`：默认模板与静态预览一致性、配置隔离、注册归一化、SVG 尺寸、状态切换、进度收敛、指针角度与非法几何检查。

## 图元清单

| 图元 | 编码 | 尺寸 | 用途 |
|---|---|---|---|
| 设备面板 | `composite-device-panel` | 300×200 | 单设备标题 + 四行实时参数 + 启动/停止按钮 |
| 设备卡片 | `composite-device-card` | 300×190 | 2×2 指标栅格的单设备摘要 |
| 开关卡片 | `composite-switch-card` | 300×190 | 启停状态 + 胶囊开关 |
| 启动条件 | `composite-start-conditions` | 300×200 | 四条条件勾叉 + 满足数量汇总 |
| 参数表单 | `composite-parameter-form` | 300×220 | 四行参数输入 + 保存/重置按钮 |
| 数据表格 | `composite-data-table` | 400×200 | 四列四行数据与状态色 |
| 信息卡片 | `composite-info-card` | 300×190 | 四行键值 + 编辑/详情入口 |
| 分组框 | `composite-group-box` | 300×190 | 虚线分组容器与拖放提示 |
| 设备列表 | `composite-device-list` | 300×210 | 三行设备摘要与状态 |
| 事件时间轴 | `composite-event-timeline` | 300×220 | 五条事件与时间刻度 |
| 设备档案 | `composite-device-profile` | 320×190 | 两列三行键值档案 |
| 折叠面板 | `composite-collapse-panel` | 300×210 | 可折叠参数区与分组入口 |
| 区块标题 | `composite-section-header` | 320×52 | 强调条 + 标题 + 更新时间 + 操作 |
| 用户卡片 | `composite-user-card` | 300×110 | 头像首字 + 姓名 + 角色 + 在线状态 |
| 告警列表 | `composite-alarm-list` | 400×220 | 级别色块 + 时间 + 点位 + 描述 |
| 趋势卡片 | `composite-trend-card` | 400×220 | 折线趋势占位 + 时间刻度 + 读数 |
| 仪表盘卡 | `composite-gauge-card` | 300×220 | 半圆刻度盘 + 指针 + 中心读数 |
| 状态灯板 | `composite-status-board` | 320×200 | 2×3 设备状态灯栅格 |
| 工艺流程条 | `composite-process-strip` | 400×140 | 三个设备节点 + 介质流向箭头 |
| 统计卡 | `composite-stat-card` | 300×140 | 大数字 + 单位 + 环比说明 |
| 分页条 | `composite-pagination-bar` | 400×52 | 上一页/页码/下一页/总条数 |
| 面包屑 | `composite-breadcrumb` | 360×40 | 四段路径层级与分隔符 |
| 步骤条 | `composite-step-bar` | 400×90 | 四步节点与完成/进行中/未开始 |
| 进度卡 | `composite-progress-card` | 300×160 | 进度条 + 百分比 + 剩余说明 |
| 报警等级图例 | `composite-alarm-legend` | 300×120 | 四级色块与处置说明 |
| 参数滑块 | `composite-slider-field` | 300×110 | 轨道手柄 + 当前值 + 量程 |

## 配置与交互边界

- 通用外观参数：`background`、`borderColor`、`textColor`、`mutedColor`、`accentColor`。
- 其余参数按图元内容命名（`title`、`value1`、`statusColor2`、`switchOn`、`expanded` 等），全部可在属性面板逐项覆盖。
- 模板只描述几何。点击开关、提交表单、翻页取数等交互应由画布 `eventBindings` 或宿主组件完成；本插件不发请求、不持久化用户输入。
- 示例数据统一使用「示例 / Demo」口径，不包含具体客户、厂区、设备编号或部署地址。

## 本机可执行的验证

```bash
node --check studio/packages/biz/scada-widgets/frontend/plugins/widget-kit.mjs
node --check studio/packages/biz/scada-widgets/frontend/plugins/composite-widgets/index.mjs
node --test studio/packages/biz/scada-widgets/frontend/plugins/composite-widgets/composite-widgets.test.mjs
# 在 ui/ 下等价入口
npm run test:composite-widgets:model
```

用例覆盖默认模板与静态预览一致、实例配置隔离、注册归一化、SVG 尺寸、状态切换、非法几何，以及「文字不越界、不互压、不压住图标底板」的布局回归（全角按 1em、半角按 0.56em 估算宽度）。

按仓库约束，本机只做代码编辑与只读静态核对；依赖安装、类型检查、前端构建与浏览器验收需在 182 TeamCity 执行：

```bash
cd ui
npm run typecheck
npm test
npm run build
```

浏览器验收：打开画面工作台图库，确认「组合控件」分类出现 26 个图元；拖入设备面板、数据表格与启动条件，修改属性后画布实时更新；导出 SVG 检查尺寸、文字与状态色。
