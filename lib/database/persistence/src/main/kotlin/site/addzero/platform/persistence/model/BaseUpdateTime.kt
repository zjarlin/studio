package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass
import java.time.LocalDateTime

/** 更新时间能力。 */
@MappedSuperclass
interface BaseUpdateTime {
    @Column(name = "update_time")
    val updateTime: LocalDateTime?
}
