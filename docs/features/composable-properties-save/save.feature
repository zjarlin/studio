# language: zh-CN
@owner-canvas @pending-backend-environment
功能: 可组合颜色属性的服务端保存
  # 执行 Studio 根 ./kotlin test -m iot-scada；当前环境阻塞见 README.md。
  场景: 颜色装饰往返保存且拒绝非法颜色
    假如 图纸包含符号图元与基本形状
    当 通过 ScadaAssetStore 保存六位十六进制颜色装饰
    那么 读回两种对象仍保留颜色
    当 保存命名色或短十六进制颜色
    那么 保存被 ValidationException 拒绝
