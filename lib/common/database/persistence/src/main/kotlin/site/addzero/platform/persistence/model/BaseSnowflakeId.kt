package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.GeneratedValue
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.MappedSuperclass
import tools.jackson.databind.annotation.JsonSerialize
import tools.jackson.databind.ser.std.ToStringSerializer

/** 雪花主键能力。 */
@MappedSuperclass
interface BaseSnowflakeId {
    @Id
    @GeneratedValue(generatorType = SnowflakeIdGenerator::class)
    @get:JsonSerialize(using = ToStringSerializer::class)
    val id: Long
}
