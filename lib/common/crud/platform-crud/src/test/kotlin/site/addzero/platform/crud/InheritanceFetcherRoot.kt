package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Discriminator
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.EntityInstantiability
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.Inheritance
import org.babyfish.jimmer.sql.InheritanceType
import org.babyfish.jimmer.sql.Table

@Entity(instantiability = EntityInstantiability.ABSTRACT)
@Table(name = "inheritance_fetcher_root")
@Inheritance(strategy = InheritanceType.JOINED)
interface InheritanceFetcherRoot {
    @Id
    val id: Long

    @Discriminator
    val kind: String

    val rootName: String?
}
