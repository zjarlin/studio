# Ktor 宿主生命周期

仓库依赖入口为 `//studio/lib/common/core/impl-application-ktor`；共享依赖由 `module.yaml`
声明的 `platform-core`、`plugin-core` 和 Ktor core 提供。宿主复用
`Application.installStarters(getKoin().getAll<AppStarter>())`，不复制插件排序或生命周期实现。

`AppStarter` 是 `InstallablePlugin<Application>`。其 `enabled`、`order`、`dependsOn`
控制安装顺序；配置与业务依赖通过宿主 Koin 图提供。安装失败直接传递到宿主启动。
`prepareDevelopmentPort` 仅服务于开发环境的端口接管，生产和桌面运行不调用该行为。

## 本地侧进程

`installStarters` 自动识别成对的 `SIDECAR_READY_FILE`、`SIDECAR_LAUNCH_ID` 环境变量。
未提供时保持普通 Web 宿主行为；提供时要求宿主在私有目录内指定本次唯一的绝对文件路径，
启动标识为 32 位十六进制字符串。使用 `-host=127.0.0.1 -port=0` 让操作系统直接分配端口。

Ktor `ServerReady` 后才读取 `engine.resolvedConnectors()`，只允许单个回环 HTTP 监听器。
握手文件以原子重命名发布 JSON：`version: 1`、`launchId`、当前 `pid` 和实际 `port`。
宿主校验启动标识、子进程 PID 和端口后再做健康检查；不得退回扫描日志或临时占用端口。
应用停止时删除握手文件；强制终止后的目录清理由父进程负责。握手失败不能视为启动成功，
父进程必须超时、回收子进程并报告日志。握手不替代业务 JWT 认证或数据库迁移校验。

## 验证

在 Studio 根目录执行 `./kotlin test -m impl-application-ktor`。
`SidecarHandshakeTest` 启动真实 Netty 随机端口，验证并行运行、PID、HTTP 可达与停止清理；
`DevelopmentPortTest` 覆盖开发端口策略。桌面 Node 父进程契约由
`packages/common/cli/test/desktop.test.js` 覆盖，真实应用集成入口为
`packages/common/cli/scripts/verify-generated-backend.mjs`。
