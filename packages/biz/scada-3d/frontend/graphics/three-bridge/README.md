# Drawing → IndustrialScene

Agent 使用入口：[AGENTS.md](./AGENTS.md)。公共 API 位于 `bridge.mjs`，仅依赖现有工业 DSL 校验器，不依赖 Three.js、网络或 DOM。

```js
const { document, warnings, sources } = drawingToIndustrial(drawing, catalog, {
  layout: 'plan', metersPerUnit: 0.01,
  equipmentOverrides: { cadRectangle: { type: 'basin', size: [8, 3, 6] } }
})
```

默认 schematic 按输入设备顺序排列不重叠网格，使用米制名义尺寸，不把流程图像素当米。plan 将图元中心按 metersPerUnit 缩放并居中；只缩放位置，设备尺寸必须用 defaultSizeByType 或 equipmentOverrides 指定。position override 是绝对米制中心坐标，不参与居中。默认标高 0、管廊 4 米。2D 顺时针角度转为 Y 轴负角度。示意布局不保证自动工艺优化，plan 不保证无碰撞。

支持泵、池、圆池、罐、风机、搅拌器、刮泥机、电机、阀门、滤池、换热器、冷却塔十二族（`EQUIPMENT_TYPES` 是唯一名单，
图元只能声明这十二族之一）。`motor` 图元唯一的 `shaft` 端口是机械出轴，
不是工艺介质口：转换成 `motor` 设备族、生成零端口并只说明一次；需要冷却水等接口用
`equipmentOverrides.ports` 显式补。横罐、反应器、压缩机、除臭塔、板框压滤机、斗式提升机、粉料仓、沼气柜、蠕动泵降级为现有族并逐台报警告；
第九轮的 17 个新设备同样走借族：水环真空泵与立式长轴泵 → `pump`（偏心叶轮、壳底水环、穿水面的长轴与喇叭口滤网不建模），
螺旋压榨机 → `scraper`，活塞空压机 → `blower`（曲轴箱与辐条飞轮不建模），三通阀 / 排泥阀 / 背压阀 / 真空破坏阀 → `valve`
（支路、活塞缸、弹簧罩与百叶格栅不建模），锥底罐 / 气液分离器 / 调压塔 / 臭氧发生器 → `tank`（锥斗、除雾折板、气腔与放电管不建模），
软化器 / 多介质过滤器 / 保安过滤器 → `filter`（树脂层、三层滤料与滤芯束不建模），斜管沉淀池与人工湿地 → `basin`（斜板束与湿生植物不建模）；
这 17 条都逐台进 `warnings`，不静默降级。6 个新仪表（雷达 / 磁翻板 / 差压 / 转子 / 含水率 / 甲烷）与 5 个新管件（排空 / 通气 / 支吊架 / 套管 / 孔板）
沿用「读数与管线本身没有设备族」的原则，不声明 `equipmentType`，转换时按未知符号逐项报告；
**池体族的池内工艺件一律不建模、也不逐台报警**——氧化沟的表曝机与环流、气浮池的溶气释放器与浮渣层、
中和池的加药立管与 pH 电极、曝气池的曝气器、紫外渠的灯管都在这一档，因为池体 + 水面这一层本身是准确的，
逐条报警只会把真正的形状降级（上面那批）淹掉；未知符号、仪表、
管件与普通 shape 默认跳过并逐项报告。CAD 基本图形只有显式 override.type 才成为设备；
这不是 CAD 实体识别或任意几何挤出。

2D catalog 只定义端口位置，没有介质和方向。推断默认值：端口按设备类型取 `air`（风机）或 `process`，
连线以流出处（起点）为准，in/out 名称对应方向、其余 both。该假设**合并成一条汇总警告并列出设备**，不再逐台重复——逐台重复会把
真正的问题（未转换的设备与连线）淹掉；真实工艺使用 overrides.ports 指定。

**推断值不能否决用户拓扑。** 介质冲突只在两侧端口都由 `equipmentOverrides.ports` 显式给出时成立；
一侧显式时另一侧跟随，两侧都推断时以流出处为准。理由是 catalog 没有介质数据，本模块的推断值之间不一致
只说明默认值不同：旧实现拿「风机=air / 池子=process」两个猜测互相比对，把水处理里最常见的
「曝气风机 → 曝气池」永久判成冲突并丢掉这条线——用户看到的报错还会指向一张他并没有写错介质的图纸。

DSL 的每个端口只有一个 `medium`，因此一个端口接了两路不同介质（曝气池进水 + 进风）时**按介质拆口**
（`in` → `in` 与 `in-air`），并说明是哪台设备、拆成了哪些口；绝不挑一个丢掉另一条线。
显式给了 `ports` 的设备不拆，按用户声明原样保留。

方向不符、缺失设备/端口、自环的每条连接都单独报告，并写明**唯一原因**
（缺设备 / 缺端口 / 方向不符 / 介质不一致 / 自环），不偷偷绕过中间管件或跨接设备。
显式介质冲突的警告只用真实值，不带「推断」字样。默认管径 0.15 米、自动管廊路由；
不是原 2D 折线的精确空间还原。

`warnings` 仍是纯字符串数组（宿主原样展示），文案为中文，与宿主 UI 一致。

绑定只在真实 variableId 可唯一对应 catalog 的 level/running/state 时映射；deviceId/key、API 脚本和歧义绑定不拼造变量名，要求显式 binding override。不转移交互、动画、可见性规则。sources 以输出设备/管线 ID 为键记录原 ID。保留 ID 和标签；非法或重复 ID 报错。全不支持/空图报错，最终统一调用 validateIndustrialScene；调用方应展示 warnings。输入与 override 均不修改。

导出 `SYMBOL_EQUIPMENT_TYPES`（图元标识 → 设备族默认映射）、`DEFAULT_CONVERSION_OPTIONS`、
`CONVERSION_OPTIONS_SCHEMA` 供 UI 与 Agent 工具共用：按钮路径用默认 options，Agent 路径把
`symbolMapping` / `equipmentOverrides` 作为工具参数下发，两条路径不再各存一份映射表。
优先级是 `equipmentOverrides.type` > 图元库声明 `equipmentType` > `symbolMapping` 兜底，
所以按钮、自然语言、CAD 覆盖三种入口对同一图元会得到同一设备族。

宿主负责图纸读取、用户确认尺寸、绑定解析、3D 预览和持久化；3D 结果随画面存在
`SCREEN` 资产的 `industrialScene` 字段（`workspace/screen-content.mjs`），与 `scadaDrawing` 平级。
当前目录测试由构建机执行：

```sh
node --test studio/packages/biz/scada-3d/frontend/graphics/three-bridge/*.test.mjs
```
