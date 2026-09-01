package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass
import java.time.LocalDateTime

/** 创建时间能力。 */
@MappedSuperclass
interface BaseCreateTime {
    @Column(name = "create_time")
    val createTime: LocalDateTime
}
