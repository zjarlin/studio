package site.addzero.objectstorage.minio

import io.minio.BucketExistsArgs
import io.minio.MakeBucketArgs
import io.minio.MinioClient
import io.ktor.server.config.ApplicationConfig

internal fun ApplicationConfig.toMinioConfig(): MinioObjectStorageConfig = MinioObjectStorageConfig(
    endpoint = required("app.objectStorage.minio.endpoint"),
    accessKey = required("app.objectStorage.minio.accessKey"),
    secretKey = required("app.objectStorage.minio.secretKey"),
    bucket = required("app.objectStorage.minio.bucket"),
    createBucket = boolean("app.objectStorage.minio.createBucket", false),
)

internal fun ensureBucket(client: MinioClient, config: MinioObjectStorageConfig) {
    val bucketExists = client.bucketExists(BucketExistsArgs.builder().bucket(config.bucket).build())
    if (!bucketExists && config.createBucket) {
        client.makeBucket(MakeBucketArgs.builder().bucket(config.bucket).build())
    } else if (!bucketExists) {
        throw IllegalStateException("MinIO bucket 不存在: ${config.bucket}")
    }
}

private fun ApplicationConfig.required(path: String): String =
    propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)
        ?: throw IllegalStateException("配置 $path 不能为空")

private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
    val value = propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty) ?: return defaultValue
    return value.toBooleanStrictOrNull() ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
}
