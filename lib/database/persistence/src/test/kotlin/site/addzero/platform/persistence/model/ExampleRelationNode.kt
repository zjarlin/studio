package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Table

/** 验证业务实体根可以继承平台图节点字段。 */
@Entity
@Table(name = "example_relation_node")
interface ExampleRelationNode : BaseNode
