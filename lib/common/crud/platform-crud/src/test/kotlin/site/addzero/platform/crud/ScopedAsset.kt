package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.ManyToOne

/** 项目隔离测试实体：通过单值 `project` 关联声明项目归属。 */
@Entity
interface ScopedAsset {
    @Id
    val id: Long

    @ManyToOne
    val project: ScopeProject?
}
