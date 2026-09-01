package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 树节点层级能力。 */
@MappedSuperclass
interface BaseTreeLevel {
    @Column(name = "tree_level")
    val treeLevel: Int?
}
