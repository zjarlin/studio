package site.addzero.platform.persistence.model

import org.babyfish.jimmer.Formula
import org.babyfish.jimmer.sql.ForeignKeyType
import org.babyfish.jimmer.sql.JoinColumn
import org.babyfish.jimmer.sql.ManyToOne
import org.babyfish.jimmer.sql.MappedSuperclass
import org.babyfish.jimmer.sql.OneToMany
import org.babyfish.jimmer.sql.Transient

/** 通用自关联树节点能力。 */
@MappedSuperclass
interface BaseTreeNode<T : BaseTreeNode<T>> {
    /** 父节点。 */
    @ManyToOne
    @JoinColumn(name = "parent_id", foreignKeyType = ForeignKeyType.FAKE)
    val parent: T?

    /** 子节点。 */
    @OneToMany(mappedBy = "parent")
    val children: List<T>

    /** 是否为叶子节点。 */
    @Formula(dependencies = ["children"])
    val leafFlag: Boolean
        get() = children.isEmpty()

    /** 从根节点到当前节点的名称路径。 */
    @Transient
    val breadcrumbs: String?

    /** 从根节点到当前节点的编号路径。 */
    @Transient
    val breadcrumbIds: List<Long>
}
