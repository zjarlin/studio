# S7 线上格式要点（`backend/drivers/siemens.ts`）

三条现场踩过的坑，改这里之前先读。

## 1. 请求头 10 字节 / 应答头 12 字节

一条作业帧是 `TPKT(4) | COTP-DT(3) | S7 头 | 参数 | 数据`。S7 头**两侧不对称**：

| 方向 | 字节 | 组成 |
| --- | --- | --- |
| 请求（Job） | 10 | `32 01 00 00`(4) + `msgId`(2) + `paramLen`(2) + `dataLen`(2) |
| 应答（Ack/Ack-Data） | 12 | `32 03 00 00`(4) + `msgId`(2) + `errClass`(1) + `errCode`(1) + `paramLen`(2) + `dataLen`(2) |

所以常量分两个：`S7_JOB_HEADER_LENGTH = 10`、`S7_HEADER_LENGTH = 12`。
**请求侧多写两个 `00`（历史上的 `.u8s(0, 0)`）会让 PLC 把帧当畸形直接断链**，
表现是 `CONNECTION_LOST：tcp://…:102 被对端关闭`，且总是在读第一个点时就断。
TPKT 长度必须是 `4 + 3 + 10 + param + data`，不是 12。

## 2. 目标 TSAP 的类型字节决定「占哪种资源」

COTP CR 里 `C2 02 <类型> <rack<<5 | slot>`：

- `0x01`：**PG 连接**（S7-1200/1500/300/400 的 `remote-rack`/`remote-slot`，槽位 2 是
  1200/1500 的 PG 默认）。每颗 CPU 只有一条，被上位机（如另一个平台的采集器）占住后
  第二家建链会被对端 **reset**；
- `0x03`：**S7 基本通信连接**（S7-200 SMART 的 HMI/第三方驱动资源），可与 PG 连接并存。

200 SMART 走 `0x03`（`model=S200Smart` 时驱动自动选），rack0/slot1 → TSAP `03 01`。
天津 5E160（192.168.31.194）的对照实验：okm-platform 长期占 PG（TSAP `10 00`），
本驱动发 `01 00` 必被 reset，发 `03 01` 稳定握手并读到数据，两家同时 ESTAB 互不影响。

## 3. 地址是裸 `Q0.5`，不是 `%Q0.5:BOOL`

`%Q0.5:BOOL` 报「地址不合法（无法识别的 S7 地址…）」。200 SMART 的位地址写 `Q0.5` /
`I0.3` / `M10.2`，`model=` 前缀只用来逐点覆盖机型（`model=S1500;DB1.DBX0.0`），
与地址正文的写不写 `%` 无关。