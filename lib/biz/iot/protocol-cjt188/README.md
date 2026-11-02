# CJ/T 188 当前数据读取

通过统一 `DeviceClient` 读取水表、燃气表当前数据块，并支持实际网络轮询观察。复用 Fox-tech 1.2.3 核心帧编解码，不启动额外进程。

仓库依赖：`//studio/lib/biz/iot/protocol-cjt188`。规划坐标 `site.addzero:protocol-cjt188`，当前没有发布 Maven 制品。使用和维护边界见 [AGENTS.md](AGENTS.md)。
