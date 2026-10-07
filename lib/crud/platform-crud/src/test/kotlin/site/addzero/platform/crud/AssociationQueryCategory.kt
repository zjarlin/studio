package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id

@Entity
interface AssociationQueryCategory {
    @Id
    val id: Long

    val name: String
}
