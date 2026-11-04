package site.addzero.platform.lowcode

import org.babyfish.jimmer.sql.Default
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id

@Entity
interface ExampleDefaultRecord {
    @Id
    val id: Long

    @Default("0")
    val status: Int
}
