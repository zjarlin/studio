package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.JoinTable
import org.babyfish.jimmer.sql.ManyToMany
import org.babyfish.jimmer.sql.ManyToOne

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
}
