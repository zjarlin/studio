# IoT 功能模块拆分验证

2026-11-03：源码迁移已实施，编译与运行验收尚未完成，不可据此发布。

## 已检查

- 原聚合源码目录的 211 个 Kotlin 文件均有迁移后的对应文件；根 src 已移除。
- 343 个历史 SQL 与拆分前 Git blob 逐字节一致。
- 46 个相邻 IoT 模块的相对依赖路径有效，生产依赖无环；新增驱动绑定模块名为 iot-driver-binding，避免与既有 iot-driver 冲突。
- 父仓和 Studio contributor 索引均指向 iot-contracts；运行时契约沿用 :lib:biz:iot 身份。
- 桌面资产/网关 Node 回归 23/23 通过；页面包注册回归 5/5 通过。
- 本次改动的 git diff --check 通过，测试引用的迁移与页面文件均存在。

## 未完成

- JVM 构建首次在共享依赖缓存遇到 Resource deadlock avoided；独立缓存重试已通过模块/插件配置解析并开始依赖模块编译，但尚未完成业务编译及测试。
- 当前父仓 .code-studio/local.yaml 对应 PostgreSQL TCP 连接被拒绝。生成契约要求可访问的真实元数据源，不能以快照或临时空库绕过。
- 前端 production 构建分别尝试 Node 26、Node 24，均在长时间无产物输出后停止；不能记为构建通过。
- 尚未执行 Electron 实机启动冒烟，未提交、推送、部署或安装。

## 继续验证

在 iot-platform 根目录、元数据源恢复后执行：

```sh
./studio/kotlin build -m backend
./studio/kotlin test -m source-generation -m iot-tests -m iot-assembly -m iot-device -m iot-product -m iot-scada -m iot-rule -m iot-protocol -m iot-alarm -m iot-prediction -m iot-collection -m iot-ingestion -m iot-driver-binding -m iot-thing -m iot-stats -m iot-agent -m iot-command -m iot-event -m iot-threshold -m backend
node --test backend/desktop/test/*.test.cjs
```

前端在 ui 运行 pnpm build，再按 backend/DESKTOP.md 完成桌面冒烟。需要隔离缓存时使用 Toolchain 的 --shared-cache-dir，勿终止其他会话的构建进程。
