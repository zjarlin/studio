# Drawing → IndustrialScene

Agent 使用入口：[AGENTS.md](./AGENTS.md)。公共 API 位于 `bridge.mjs`，仅依赖现有工业 DSL 校验器，不依赖 Three.js、网络或 DOM。

```js
const { document, warnings, sources } = drawingToIndustrial(drawing, catalog, {
  layout: 'plan', metersPerUnit: 0.01,
  equipmentOverrides: { cadRectangle: { type: 'basin', size: [8, 3, 6] } }
})
```

默认 schematic 按输入设备顺序排列不重叠网格，使用米制名义尺寸，不把流程图像素当米。plan 将图元中心按 metersPerUnit 缩放并居中；只缩放位置，设备尺寸必须用 defaultSizeByType 或 equipmentOverrides 指定。position override 是绝对米制中心坐标，不参与居中。默认标高 0、管廊 4 米。2D 顺时针角度转为 Y 轴负角度。示意布局不保证自动工艺优化，plan 不保证无碰撞。

支持泵、池、圆池、罐、风机、搅拌器、刮泥机、阀门八族。横罐、反应器、压缩机降级为现有族并报警告；未知符号、仪表、管件与普通 shape 默认跳过并逐项报告。CAD 基本图形只有显式 override.type 才成为设备；这不是 CAD 实体识别或任意几何挤出。

2D catalog 只定义端口位置，没有介质和方向。默认 process（风机 air）、in/out 名称对应方向，其余 both，并明确报告假设；真实工艺使用 overrides.ports 指定。介质不匹配、反向、缺失端点的每条连接均报告，不偷偷绕过中间管件或跨接设备。默认管径 0.15 米、自动管廊路由；不是原 2D 折线的精确空间还原。

绑定只在真实 variableId 可唯一对应 catalog 的 level/running/state 时映射；deviceId/key、API 脚本和歧义绑定不拼造变量名，要求显式 binding override。不转移交互、动画、可见性规则。sources 以输出设备/管线 ID 为键记录原 ID。保留 ID 和标签；非法或重复 ID 报错。全不支持/空图报错，最终统一调用 validateIndustrialScene；调用方应展示 warnings。输入与 override 均不修改。

导出 DEFAULT_CONVERSION_OPTIONS、CONVERSION_OPTIONS_SCHEMA 供 UI 和 Agent 工具共用。宿主负责图纸读取、用户确认尺寸、绑定解析、3D 预览和持久化。当前目录测试由构建机执行：

```sh
node --test studio/packages/biz/scada-ui/src/graphics/three-bridge/*.test.mjs
```
