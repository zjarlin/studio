package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.JoinTable
import org.babyfish.jimmer.sql.ManyToMany
import org.babyfish.jimmer.sql.ManyToOne
import org.babyfish.jimmer.sql.Transient

@Entity
interface AssociationQueryRecord {
    @Id
    val id: Long

    @ManyToOne
    val primaryCategory: AssociationQueryCategory?

    @ManyToMany
    @JoinTable(
        name = "record_category_mapping",
        joinColumnName = "record_id",
        inverseJoinColumnName = "category_id",
    )
    val categories: List<AssociationQueryCategory>

    /** 瞬态属性：不进数据库列，不能作为查询条件下推到 SQL。 */
    @Transient
    val displayLabel: String
}
