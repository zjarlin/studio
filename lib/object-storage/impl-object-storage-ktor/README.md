# 对象存储具体实现和配置

目录：
[starter-object-storage](/E:/code/java/okm-aio/lib/starter/starter-object-storage)
核心文件有两个。
[ObjectStorageStarter.kt (line 19)](/E:/code/java/okm-aio/lib/starter/starter-object-storage/src/main/kotlin/site/addzero/starter/objectstorage/ObjectStorageStarter.kt:19)
负责：
读取 type 配置
根据 type 选择适配器
把适配器注册到依赖注入容器
目前：
type=pg
↓
PostgresObjectStorageAdapter
[PostgresObjectStorageAdapter.kt (line 10)](/E:/code/java/okm-aio/lib/starter/starter-object-storage/src/main/kotlin/site/addzero/starter/objectstorage/PostgresObjectStorageAdapter.kt:10)
负责真正操作 PostgreSQL：
把文件二进制写进数据库
从数据库读取文件二进制
删除数据库中的文件内容
判断文件是否存在
对应的建表文件：
[V20260808_150000__platform_object_storage.sql (line 1)](/E:/code/java/okm-aio/lib/starter/starter-object-storage/src/main/resources/db/migration/V20260808_150000__platform_object_storage.sql:1)
文件内容最终保存在：
platform_object_storage 表
└── content BYTEA：文件二进制内容