package site.addzero.platform.persistence.model

import io.snowflake.core.SnowflakeGenerator as CoreSnowflakeIdGenerator
import org.babyfish.jimmer.sql.meta.UserIdGenerator
import java.lang.management.ManagementFactory

class SnowflakeIdGenerator : UserIdGenerator<Long> {
    override fun generate(entityType: Class<*>?): Long = generator.nextId()

    private companion object {
        private const val NODE_ID_BITS = 5
        private const val NODE_ID_MASK = (1 shl NODE_ID_BITS) - 1
        private const val INSTANCE_ID_MASK = (1 shl (NODE_ID_BITS * 2)) - 1

        private val instanceId = ManagementFactory.getRuntimeMXBean().name.hashCode() and INSTANCE_ID_MASK
        private val generator =
            CoreSnowflakeIdGenerator(
                dataCenterId = (instanceId shr NODE_ID_BITS).toLong(),
                nodeId = (instanceId and NODE_ID_MASK).toLong(),
            )
    }
}
