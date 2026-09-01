package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.GeneratedValue
import org.babyfish.jimmer.sql.Id

@Entity
interface HandwrittenParent {
    @Id
    @GeneratedValue
    val id: Long
}
