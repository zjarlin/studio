# FBD 维护入口

本切片负责 SCADA 图纸中的纯数据计算。先读 README.md；不要装配 BaklavaJS Vue 渲染器，不要新增第二份场景、撤销栈或计算调度算法。

公开职责：`model.mjs` 提供端口与 `validateDataGraph(scene)`；`engine.mjs` 提供 `createDataflow(scene).run(readings, now)`；`plugin.mjs` 提供现有图库的 `FBD_PLUGIN`；`presentation.mjs` 只生成运行副本。`readings` 使用现有 `DrawingReading`，函数返回 `{blocks, outputs}`，包裹值、质量和采样时间。

新增操作必须同步模型、计算实现、插件名称、JVM `ScadaDrawingFbd.kt` 与正反例；计算不得执行脚本、发请求、写设备。缺失输入不能补成零，类型不做隐式转换。连接必须显式 `kind: 'data'`，未标记旧线仍是工艺管线。

依赖由宿主 `ui/package.json` 和 npm 锁文件提供。`npm run verify:fbd` 需要真实浏览器，在 182 TeamCity 执行；本地可做编辑与静态检查。测试不能只看模型值，还必须验真实画布绘制、保存重载、模式切换和失效数据。
