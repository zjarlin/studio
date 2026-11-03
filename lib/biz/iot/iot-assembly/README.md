# iot-assembly

负责 IoT assembly 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-assembly`。

跨功能持久化复用 `AssemblyDatabase.read/transaction`、`Connection.rows/execute`、SQL 方言扩展与 `assemblyMapper`；SCADA、规则和接入模块不复制这些实现。调用方仍负责项目授权和 SQL 的租户条件，事务入口本身不替调用方完成业务授权。装配身份转换、关系写入与内部运行态仍保持 internal。
