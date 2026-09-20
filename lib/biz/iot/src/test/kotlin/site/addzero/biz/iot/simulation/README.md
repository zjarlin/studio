# 模拟器持久化验证

`SimulatorStoreIntegrationTest` 在指定测试库创建独立 schema，检查配置版本、租户隔离、运行状态约束及日志数值类型，结束时清理 schema。

从仓库根执行 `IOT_TEST_JDBC_URL=jdbc:postgresql://... IOT_TEST_DB_USER=... IOT_TEST_DB_PASSWORD=... ./kotlin test -m iot`。协议联通由独立库的真实 socket 测试负责。
