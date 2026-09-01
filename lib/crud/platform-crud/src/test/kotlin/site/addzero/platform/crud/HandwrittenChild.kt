package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.GeneratedValue
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.ManyToOne

@Entity
interface HandwrittenChild {
    @Id
    @GeneratedValue
    val id: Long

    @ManyToOne
    val parent: HandwrittenParent?
}
