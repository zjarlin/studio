package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.Default
import org.babyfish.jimmer.sql.MappedSuperclass
import site.addzero.dictionary.translation.Dict

/** 通用启停状态能力。 */
@MappedSuperclass
interface BaseStatus {
    @get:Dict("common_status")
    @Column(name = "status")
    @Default("1")
    val status: Int
}
