# 可组合属性服务端保存验收

负责人：画布 / 后端。前端已完成并有证据：[浮动表单切片](../../finished/composable-properties-form/README.md)。这里仅跟踪尚未跑通的服务端集成验收，不重复前端状态。

实现已落地：`ScadaAssetValidation.kt` 的装饰字段白名单包含 `color`，复用六位十六进制颜色校验；`ScadaAssetStoreTest.kt` 增加「图元可组合颜色装饰接受十六进制并拒绝非法颜色」。

2026-11-12 在 182 隔离目录尝试 `KOTLIN_CLI_JAVA_HOME=/opt/jdk-25 ./kotlin test -m iot-scada`（Studio 根）。构建任务在测试执行前失败，原因是缺少 `METADATA_DB_JDBC_URL` 与 `.code-studio/contributors.json`。原始日志：182 `/tmp/scada-properties-01a1cdfb/backend-studio.log`。此前消费宿主根尝试也受宿主模块 `//lib/water-treatment-lib` 缺失阻塞。未修改活动 CI、元数据库或生产配置来绕过此限制。

> 2026-11-12 之后：元数据代码生成器与 `METADATA_DB_*` 构建期依赖已整体删除，本目录不再是阻塞条件；如仍需该用例，按「继续验证」在构建机直接执行即可。

待具备完整 CI 元数据库和 contributor 上下文后，在构建机 Studio 根执行 `./kotlin test -m iot-scada`，确认新用例通过并记录原始结果，然后归档本活动规格。
