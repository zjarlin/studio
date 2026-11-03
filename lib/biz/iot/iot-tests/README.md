# iot-tests

跨功能路由、生成元数据与历史迁移回归。功能自身单元测试留在各功能模块；本模块不发布业务 API，不进入宿主依赖。文件型迁移断言读取相邻 iot-contracts，数据库测试只能使用隔离测试库。

维护指南见 [AGENTS.md](AGENTS.md)。模块尚未独立发布，仓库路径为 `lib/biz/iot/iot-tests`。

