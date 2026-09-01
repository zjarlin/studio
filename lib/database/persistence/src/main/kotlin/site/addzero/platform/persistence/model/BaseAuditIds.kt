package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass
import tools.jackson.databind.annotation.JsonSerialize
import tools.jackson.databind.ser.std.ToStringSerializer

/** 不绑定具体身份实体的操作人编号能力。 */
@MappedSuperclass
interface BaseAuditIds {
    @Column(name = "updater")
    @get:JsonSerialize(using = ToStringSerializer::class)
    val updater: Long?

    @Column(name = "creator")
    @get:JsonSerialize(using = ToStringSerializer::class)
    val creator: Long?
}
