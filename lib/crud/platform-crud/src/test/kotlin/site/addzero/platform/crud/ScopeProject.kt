package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id

/** 项目隔离测试实体：项目本身无项目维度。 */
@Entity
interface ScopeProject {
    @Id
    val id: Long
}
