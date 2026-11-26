# 已完成功能归档

日常检索、规划和进度汇报默认排除此目录；仅在明确追溯或当前问题确需历史证据时读取。

- [CLI 初始化对齐完成阶段](cli-alignment.md)：历史记录；脚手架 CLI（`packages/common/cli`）已于 2026-11-14 整体删除，不再有活动文档。
- [IoT 旧重构记录](iot-refactor/README.md)：2026-09 已完成阶段，保留原始边界与计数。
- [IoT 旧协议采集验收](iot-refactor/protocol-collection-e2e.md)：保留当时的协议矩阵及同目录 JSON 证据，不作为当前模拟器架构或部署方式。

尚未完成的 [应用插件体系](../app-plugin.feature) 仍为活动规格，不因当前已有插件基础接口而归档。

- [可组合属性保存验收](composable-properties-save/README.md)：2026-11-13，目标颜色往返用例通过；模块套件132成功、1跳过、0失败。
- [canvas-ui 单组件决策](canvas-ui-adoption/README.md)：2026-11-13，Ripple原生视觉门禁失败，决定当前不采纳；DOM回退与交互对照通过，未复制候选到产品。
- [ComponentLayer 独立叠层](html-in-canvas-component-layer/README.md)：2026-11-12，构建期注册的 Vue 组件进入独立 drawable canvas，能力不足或绘制失败时回落普通 DOM；六组研究的其余范围仍由 [活动索引](../features/README.md) 维护。
- [可组合属性浮动表单](composable-properties-form/README.md)：2026-11-12，选中图元后的非模态表单（颜色/动画/背景/边框/阴影/透明度），经既有绘图命令更新 `decoration`/`animations`，支持撤销重做与图纸序列化。
- [SCADA UI 模块化规划](scada-ui-modularization/README.md)：2026-11-26 归档。保留拆分前的 CodeQL 可达性基线与目标边界；拆包实施与现行契约归 [scada-feature-packages](../features/scada-feature-packages/README.md)，`.feature` 的 `@planned` 与 `# 尚未实现` 是历史基线，不是待办。
- [HTML-in-Canvas 安全边界](html-in-canvas-embedding/README.md)：2026-11-26 归档。iframe/`srcdoc`/跨源像素矩阵与「画进 canvas 不是隔离」的结论；作者 HTML 继续走沙箱 iframe，不为取像素放宽 sandbox。
