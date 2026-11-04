package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 通用备注能力。 */
@MappedSuperclass
interface BaseRemark {
    @Column(name = "remark")
    val remark: String?
}
