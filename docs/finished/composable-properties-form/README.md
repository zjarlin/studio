# 可组合属性浮动表单（前端切片）

2026-11-12 完成前端实现与验收。选中图元后出现画布内的非模态表单，可拖动、方向键移动、Esc 关闭；顶部「可组合属性 / 颜色 / 动画 / 元素属性 / 空间位置」始终可点击。关闭后再点击同一图元可重开，切换选择刷新表单，删除/取消选择/运行模式关闭表单。

六种能力：颜色、动画、背景、边框、阴影、透明度。能力以 `capabilities.mjs` 的字段装饰器组合，经现有绘图命令更新 `decoration` / `animations`，支持撤销重做、复制及图纸序列化。增删只影响自身配置，不修改图元定义。动画映射已有绑定数据到旋转/缩放/位移；不是自动循环时间线。颜色覆盖调色板强调色或基本形状填充，不自动改变图片、固定色或任意 Vue 组件。

实现说明：[graphics/README.md](../../../packages/biz/scada/scada-editor/frontend/graphics/README.md)。规格：[form.feature](./form.feature)。

## 验收证据

在 182 的隔离快照 `/tmp/scada-properties-01a1cdfb` 执行，未发布站点。快照基于消费宿主 `60c3b54b554b123e780dee5216d0f2d59c63a369`、Studio `5e51a6f5387a0ec02084c08b65b5faf801e68076` 及当前工作区改动；不代表这些提交本身包含本功能。

- graphics 目录模型测试 30/30：`model.log`（该日志未入库，同目录 `evidence/checks.json` 是入库存证）。新增用例覆盖组合互不干扰、原值恢复、动画绑定前提、序列化/SVG 与非法颜色拒绝。
- 定向 `vue-tsc --noEmit -p scripts/composable-properties/tsconfig.json` 通过；同一条 `&&` 命令随后执行浏览器验收：`frontend.log`（该日志未入库，浏览器证据见同目录 `evidence/*.png` 与 `checks.json`）。
- Chrome 157.0.8103.78、headed + Xvfb：13/13 组真实输入检查、无浏览器错误：[checks.json](./evidence/checks.json)。颜色检查采形状内部 bbox 的全部像素，要求覆盖率 >97% 且主导色正确；错误色与空白区域负样本被同一断言拒绝。动画编辑输出 45°，运行态实际旋转 45°，设计文档仍为 0°。
- [桌面深色](./evidence/desktop-dark.png)、[窄屏浅色](./evidence/narrow-light.png)、[动画表单](./evidence/motion-form.png)、[运行态旋转](./evidence/runtime-motion.png)。截图均为活的实际编辑器，人工检查了布局。

验收命令（复现，构建机，消费宿主 `ui/`）：

```sh
node --test ../studio/packages/biz/scada-kernel/frontend/graphics/{capabilities,decoration,motion,state-swatches}.test.mjs \
           ../studio/packages/biz/scada-widgets/frontend/graphics/symbol-components.test.mjs
CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run verify:composable-properties
```

`verify:composable-properties` 串行执行定向模型测试、类型检查和真实编辑器浏览器脚本。测试入口 `scripts/composable-properties/` 使用 Vue Router 和 i18n 挂载 `IndustrialLibrary`；探针只读公开文档、视口与渲染几何，修改必须走真实点击/输入。

## 后端保存验收另列

服务端已增加 `decoration.color` 白名单及十六进制校验，也已补保存/拒绝非法颜色用例。2026-11-13 已在隔离 SQLite 库实际通过，证据见 [可组合属性保存验收](../composable-properties-save/README.md)。前端保存重载证据只证明图纸序列化，不替代数据库集成测试。

## 范围

选中图元后出现画布内的**非模态**属性表单（可拖动、方向键移动、`Esc` 关闭，顶部五项页签常驻可点），
以及六种能力——颜色、动画、背景、边框、阴影、透明度——以 `capabilities.mjs` 的字段装饰器组合，
经既有绘图命令更新 `decoration` / `animations`。

## 不做

- 不修改图元定义：增删只影响该实例自身的配置，支持撤销重做、复制与图纸序列化。
- 不做自动循环时间线：动画只按已有绑定数据映射到旋转/缩放/位移。
- 不改调色板之外的配色来源：颜色只覆盖调色板强调色或基本形状填充，不自动改图片、固定色或任意 Vue 组件。
- 不含服务端保存：`decoration.color` 白名单与非法颜色拒绝另在
  [可组合属性保存验收](../composable-properties-save/README.md) 验收。
