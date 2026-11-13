# 可组合属性服务端保存验收

负责人：画布 / 后端。范围：可组合颜色装饰的服务端保存与非法颜色拒绝。前端证据见[浮动表单切片](../../finished/composable-properties-form/README.md)。不涉及部署、生产数据库或 PostgreSQL 环境搭建。

实现：`ScadaAssetValidation.kt` 的装饰字段白名单包含 `color`，复用六位十六进制颜色校验；`ScadaAssetStoreTest.kt` 包含「图元可组合颜色装饰接受十六进制并拒绝非法颜色」。

## 2026-11-13 验收结果

在 182 构建机隔离目录 `/opt/feature-progress-backend-20261113` 使用当前工作区源码快照执行，退出码 **0**：133 个测试发现，132 个成功，1 个跳过，0 个失败；测试阶段耗时 180.259 秒。

JUnit XML 中目标用例 `ScadaAssetStoreTest.图元可组合颜色装饰接受十六进制并拒绝非法颜色(Path)` 实际执行并通过，耗时 2.014 秒，没有 failure/error/skipped 节点。该用例验证符号图元与基本形状的六位颜色往返保存，并拒绝命名色与三位颜色。

跳过的是 `PostgresScadaAssetTest.数据库锁隔离多个连接的提交且租户资产投影到图节点(Path)`：未设置 `IOT_TEST_JDBC_URL`。因此本次证据覆盖目标颜色用例与 SQLite 集成套件，**不声称 PostgreSQL 集成测试通过**。

原始证据均在 182：

- `/opt/feature-progress-backend-20261113/backend-validation-utf8.log`
- `/opt/feature-progress-backend-20261113/build/reports/iot-scada/jvm/TEST-junit-jupiter.xml`
- 首次失败日志 `/opt/feature-progress-backend-20261113/backend-validation.log`：SSH 继承 `LC_ALL=zh_CN.UTF-8`，而主机未安装该 locale，中文测试输出路径触发 `InvalidPathException`。命令级改用已有 `C.UTF-8` 后通过，未修改系统配置。
- 目标测试源码 SHA-256：`5a5ac6a539ff758f06228824aa0606efb0ad1967906b1c923edfcfb0c21da0b2`；本地与验证快照一致。

## 验收命令

源码由 `/opt/feature-progress-20261113` 复制；构建缓存从既有 CI 工作区复制至独立目录，活动 CI 未修改。Kotlin/Maven 缓存与临时目录也隔离，未连接生产数据库。

```bash
cd /opt/feature-progress-backend-20261113
LANG=C.UTF-8 LC_ALL=C.UTF-8 \
KOTLIN_CLI_JAVA_HOME=/opt/jdk-25 \
KOTLIN_CLI_BOOTSTRAP_CACHE_DIR="$PWD/.validation-home/.cache/JetBrains/Kotlin/cli" \
KOTLIN_CLI_JAVA_OPTIONS="-Duser.home=$PWD/.validation-home -Djava.io.tmpdir=$PWD/.validation-tmp" \
./studio/kotlin test -m iot-scada > backend-validation-utf8.log 2>&1
```

2026-11-12 曾受元数据构建上下文阻塞；生成器与 `METADATA_DB_*` 构建依赖已退役，本次实际运行确认它们不再阻塞此验收。目标范围已有通过证据，2026-11-13 归档；后续 PostgreSQL 环境验收不混入本条 SQLite 结果。
