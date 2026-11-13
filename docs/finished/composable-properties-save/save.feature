# language: zh-CN
@owner-canvas @verified
功能: 可组合颜色属性的服务端保存
  # 2026-11-13 在 182 隔离目录执行 ./studio/kotlin test -m iot-scada，退出码 0。
  # 目标用例实际通过；132 成功、1 跳过、0 失败，完整证据与命令见 README.md。
  # 跳过项为缺少 IOT_TEST_JDBC_URL 的 PostgreSQL 锁隔离测试，不代表 PostgreSQL 验收通过。
  场景: 颜色装饰往返保存且拒绝非法颜色
    假如 图纸包含符号图元与基本形状
    当 通过 ScadaAssetStore 保存六位十六进制颜色装饰
    那么 读回两种对象仍保留颜色
    当 保存命名色或短十六进制颜色
    那么 保存被 ValidationException 拒绝
