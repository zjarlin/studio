package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 通用名称能力。 */
@MappedSuperclass
interface BaseNamed {
    @Column(name = "name")
    val name: String?
}
