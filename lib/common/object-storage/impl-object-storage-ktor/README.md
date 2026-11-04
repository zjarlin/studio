# 对象存储具体实现和配置

本模块位于 `studio/lib/common/object-storage/impl-object-storage-ktor`，负责读取对象存储类型配置、选择 provider，并把 `ObjectStorage` 注册到依赖注入容器。公共接口与 provider SPI 位于相邻的 `../spi-object-storage`。

- Ktor 装配入口：`src/main/kotlin/site/addzero/objectstorage/starter/ObjectStorageStarter.kt`
- 配置 SPI：`src/main/kotlin/site/addzero/objectstorage/starter/ObjectStorageConfigSpi.kt`
- PostgreSQL provider：`../impl-object-storage-postgresql/src/main/kotlin/site/addzero/objectstorage/postgresql/PostgresObjectStorageAdapter.kt`
- PostgreSQL 建表迁移：`../impl-object-storage-postgresql/src/main/resources/db/migration/V20260808_150000__platform_object_storage.sql`

PostgreSQL provider 将文件二进制写入 `platform_object_storage` 表的 `content BYTEA` 列，并实现读取、删除和存在性判断；桌面端可使用 `../impl-object-storage-local`。
