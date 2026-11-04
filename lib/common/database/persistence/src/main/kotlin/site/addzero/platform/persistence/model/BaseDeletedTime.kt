package site.addzero.platform.persistence.model

import java.time.LocalDateTime
import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.LogicalDeleted
import org.babyfish.jimmer.sql.MappedSuperclass

/** 删除时间逻辑删除能力。 */
@MappedSuperclass
interface BaseDeletedTime {
    @Column(name = "deleted_time")
    @LogicalDeleted("now")
    val deletedTime: LocalDateTime?
}
