package site.addzero.platform.crud

import org.babyfish.jimmer.sql.DiscriminatorValue
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Table

@Entity
@Table(name = "inheritance_fetcher_child")
@DiscriminatorValue("CHILD")
interface InheritanceFetcherChild : InheritanceFetcherRoot {
    val childName: String?
}
