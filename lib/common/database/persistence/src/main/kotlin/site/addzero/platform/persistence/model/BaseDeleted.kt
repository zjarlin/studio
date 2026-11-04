package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.Default
import org.babyfish.jimmer.sql.LogicalDeleted
import org.babyfish.jimmer.sql.MappedSuperclass

/** 数值逻辑删除能力。 */
@MappedSuperclass
interface BaseDeleted {
    @Column(name = "deleted")
    @Default("0")
    @LogicalDeleted("1")
    val deleted: Int
}
