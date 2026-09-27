# 对象存储

提供对象存储 SPI 与实现。

- PostgreSQL：数据库 BYTEA 存储。
- MinIO：独立 S3 兼容对象存储。
- [Local](impl-object-storage-local/README.md)：本地持久化目录，供桌面单机或有持久化磁盘的宿主使用。

宿主通过 `app.objectStorage.type` 选择 `pg`、`minio` 或 `local`；业务代码只依赖 `ObjectStorage`。
