# 使用与维护

本目录是 DrawingScene 到既有 IndustrialScene 的只读适配器。先读 README.md；消费 `bridge.mjs` 的 drawingToIndustrial、DEFAULT_CONVERSION_OPTIONS、CONVERSION_OPTIONS_SCHEMA。类型见 bridge.d.mts，最小示例见 README。

依赖真实入口：`@scada-kernel/protocol/industrial-scene-dsl.mjs`（`scada-kernel/frontend/protocol/`）。不要另造 DSL、设备几何或绕过 validateIndustrialScene；宿主负责选择 catalog、展示警告、绑定解析和保存。无运行时安装、连接、清理或生命周期动作。转换失败直接抛错，不能吞掉并展示为成功。返回 sources 供宿主追溯。

新映射必须有真实 catalog 语义依据；未知设备/连接明确报告，不能凭外观猜测介质或静默丢线。所有写操作局限本目录。验证用 `cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-3d/frontend/graphics/three-bridge/*.test.mjs'`（2026-11-21 本地实测 19 条全绿）；从仓库根直跑 `node --test` 会因别名未注册而报缺包。
