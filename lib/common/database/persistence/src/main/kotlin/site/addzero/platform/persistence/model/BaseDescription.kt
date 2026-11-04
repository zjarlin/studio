package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 通用描述能力。 */
@MappedSuperclass
interface BaseDescription {
    @Column(name = "description")
    val description: String?
}
