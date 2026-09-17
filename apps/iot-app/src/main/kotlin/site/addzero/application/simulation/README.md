# 模拟引擎宿主装配

JVM SDK 与 S7 本机库随 JAR 部署，无 Python 运行环境。宿主提供生命周期和定期失效检查，仅由用户启动协议服务器。虚拟串口通过 IOT_SIMULATOR_SERIAL_BRIDGE 指定 socat 路径，默认 socat；普通网络协议不使用该工具。
