package site.addzero.objectstorage.minio

/** MinIO 连接配置。 */
data class MinioObjectStorageConfig(
    val endpoint: String,
    val accessKey: String,
    val secretKey: String,
    val bucket: String,
    val createBucket: Boolean,
)

