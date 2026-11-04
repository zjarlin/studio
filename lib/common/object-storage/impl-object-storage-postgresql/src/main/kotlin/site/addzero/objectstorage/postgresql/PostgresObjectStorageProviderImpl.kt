package site.addzero.objectstorage.postgresql

import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.objectstorage.ObjectStorage
import site.addzero.objectstorage.ObjectStorageProviderSpi

/** PostgreSQL 对象存储 provider 的 Koin 入口。 */
@Module
@Configuration
@ComponentScan("site.addzero.objectstorage.postgresql")
class PostgresObjectStorageProviderKoinModule

/** 使用 PostgreSQL BYTEA 的对象存储 provider。 */
@Single
class PostgresObjectStorageProviderImpl(
    private val connectionManager: TxConnectionManager,
) : ObjectStorageProviderSpi {
    override val id: String = "pg"

    override fun create(): ObjectStorage = PostgresObjectStorageAdapter(connectionManager)
}
