# 本地文件对象存储

独立 `local` provider，复用平台 ObjectStorage SPI，支持原子覆盖、流式读写和范围读取。
适用于 Electron 桌面侧 JVM 后端，也可由普通 Ktor 宿主选择。

仓库依赖：`//studio/lib/common/object-storage/impl-object-storage-local`。尚未发布 Maven 制品。
配置、生命周期、限制和测试命令见 [AGENTS.md](AGENTS.md)。
