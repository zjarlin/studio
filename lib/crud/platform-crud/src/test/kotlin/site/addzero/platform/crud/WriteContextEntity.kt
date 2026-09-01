package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.ManyToOne

@Entity
interface WriteContextEntity {
    @Id
    val id: Long

    @ManyToOne
    val creator: WriteContextUser?

    @ManyToOne
    val updater: WriteContextUser?

}
