# SSH 隧道传输

给任意 TCP 驱动加一条 SSH 本地端口转发，用于设备只在现场内网可见、平台必须经跳板机接入的场景。

## 用法

隧道不是独立协议驱动，而是连接地址上的 `ssh.*` 查询参数；参数摘掉后剩下的仍是同一个直连地址：

```
modbus-tcp:tcp://10.0.0.5:502?default-unit-identifier=1
  &ssh.host=gateway.example.com&ssh.port=22&ssh.user=iot&ssh.password=***
```

| 参数 | 说明 |
| --- | --- |
| `ssh.host` | 跳板机主机；填写即启用隧道 |
| `ssh.port` | SSH 端口，默认 22 |
| `ssh.user` | SSH 用户名（必填） |
| `ssh.password` 或 `ssh.private-key` | 二者至少一个；私钥支持 OpenSSH 与 PEM |
| `ssh.passphrase` | 私钥口令，可选 |
| `ssh.fingerprint` | 跳板机公钥指纹（如 `SHA256:…`）；填写后必须匹配 |

## 行为边界

- 转发端口由系统分配并只监听 `127.0.0.1`；同一跳板机上的多台设备复用一条 SSH 会话、各自独立转发。
- 会话断开后池会重建隧道，不会把已失效端口继续交给驱动。
- 串口地址（`:serial://`）不支持隧道，必须改用串口服务器或 TCP 网关。
- `validate` 只做语法校验，不建立 SSH 连接：离线可用，不把「连不上」当成「地址非法」。

## 验证

```sh
./kotlin test -m protocol-ssh-tunnel
```

测试在本机起真实 Apache SSHD 服务器与真实 TCP 目标，覆盖隧道打通、会话复用、参数重写、IPv6 目标、错误密码、缺参数拒绝。
