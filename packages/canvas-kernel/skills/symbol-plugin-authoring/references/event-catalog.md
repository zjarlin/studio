# 事件与动作目录

## ScadaEventType

- `LOAD`：宿主完成节点加载后主动派发。
- `CLICK`：Leafer `tap`。
- `DOUBLE_CLICK`：Leafer `double_tap`。
- `POINTER_DOWN` / `POINTER_UP`：Leafer 指针按下/抬起。
- `POINTER_HOLD`：宿主在指针或等价键持续按下达到反应时间后派发一次。
- `CHANGE`：宿主数据变化后主动派发。
- `ENTER` / `LEAVE`：Leafer 指针进入/离开。
- `TIMER`：宿主定时器主动派发。

设计态 `editing=true` 不派发；运行态由 `ScadaCanvas` emit `event`。`LOAD`、`CHANGE`、`TIMER` 使用暴露的 `dispatch(type, nodeId, value)` 主动派发。

## ScadaAction

动作类型为 `WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW`、`SHOW_MESSAGE`、`HTTP_REQUEST`、`DELAY`。插件事件由 `events.onEvent` 声明默认动作；项目图纸也可在节点 `eventBindings` 保存用户动作，两者在运行态合并。iot-platform 将设备写入、内部变量写入、流程和 HTTP 请求提交至项目级 JVM 动作服务；要求项目成员与工程写权限，设备必须属于项目。HTTP 仅在 `SCADA_HTTP_ACTION_ALLOWED_ORIGINS` 精确 origin 白名单内可用，默认关闭且不跟随重定向。画面导航、消息和延迟由 UI 宿主处理。内核只传递事件，不执行动作。
