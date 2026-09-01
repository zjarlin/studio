package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass
import site.addzero.dictionary.translation.Dict

/** 可由业务实体继承根复用的关系图节点能力。 */
@MappedSuperclass
interface BaseNode : BaseSnowflakeId, BaseNamed, BaseNamespace {
    @get:Dict("node_type")
    @Column(name = "node_type")
    val nodeType: String
}
