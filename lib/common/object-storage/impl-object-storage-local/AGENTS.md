# 本地对象存储

本模块为桌面单机和有持久化磁盘的 JVM 宿主提供 `local` 对象存储 provider。
仓库依赖入口是 `lib/common/object-storage/impl-object-storage-local/module.yaml`，尚未发布 Maven 制品。
复用 `spi-object-storage` 的 ObjectStorage、ObjectStorageProviderSpi 和
`impl-object-storage-ktor` 的 provider 选择与 Koin 装配，不定义另一套文件上传 API。

## 使用

宿主依赖本模块，并通过现有 Koin 编译插件收集 `LocalObjectStorageProviderKoinModule`。
业务服务仍注入 `ObjectStorage`。宿主配置如下，环境变量必须是可写的绝对目录：

```yaml
app:
  objectStorage:
    type: local
    local:
      directory: "$OBJECT_STORAGE_DIRECTORY"
```

非 Ktor 调用方可使用 `LocalObjectStorage(Path.of(absoluteDirectory))`。
目录在创建实例时建立；数据在重新创建实例和重启后保留，不要求数据库或网络服务。
目录必须由宿主独占管理，不能暴露给不可信用户修改、替换文件或符号链接。

## 文件与生命周期

对象键按 UTF-8 做 SHA-256 后映射到固定文件名，不将斜线、盘符或 `..` 当作路径。
同键覆盖写先验证声明长度，再在同一目录原子替换。文件系统不支持原子替换时直接报错，
不回退到删除旧文件后写入；异常上传不会破坏旧内容。进程意外终止可能留下 `.pending` 文件，
宿主确认无上传进行后才可清理。文件名是内部存储格式，业务层不得依赖或重命名。

读写仅关闭本模块打开的文件，不关闭调用方 InputStream/OutputStream；范围读取首尾包含，
超出文件结尾时截到 EOF，缺失对象返回 false。权限错误和符号链接读取错误向上传播。
配置目录、磁盘空间、备份、数据库与附件的一致性和访问权限由宿主负责。
本实现不提供跨设备同步或数据库事务回滚；多设备共享应使用远程对象存储实现。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```sh
./kotlin test -m impl-object-storage-local
```

`LocalObjectStorageTest` 验证覆盖写、重建后读取、范围读取、异常上传、路径隔离及并发可见性。
`LocalObjectStorageProviderTest` 验证实际 provider 配置及现有 starter 的选择行为。
