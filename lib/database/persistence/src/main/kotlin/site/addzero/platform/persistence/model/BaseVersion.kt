package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass
import org.babyfish.jimmer.sql.Version

/** 乐观锁能力。 */
@MappedSuperclass
interface BaseVersion {
    @Column(name = "version")
    @Version
    val version: Int
}
