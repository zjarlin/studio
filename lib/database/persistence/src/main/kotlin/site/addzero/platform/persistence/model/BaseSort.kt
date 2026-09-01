package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 手工排序能力。 */
@MappedSuperclass
interface BaseSort {
    @Column(name = "sort")
    val sort: Int?
}
