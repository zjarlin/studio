package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Table
import tools.jackson.databind.annotation.JsonSerialize
import tools.jackson.databind.ser.std.ToStringSerializer

/** 通用关系图的有向边。 */
@Entity
@Table(name = "base_node_relation")
interface BaseNodeRelation : BaseEntity {
    /** 所属关系图编号；空值表示未分区的默认关系图。 */
    @Column(name = "graph_id")
    @get:JsonSerialize(using = ToStringSerializer::class)
    val graphId: Long?

    /** 关系图布局版本。 */
    @Column(name = "graph_version")
    val graphVersion: Int

    /** 起始节点编号。 */
    @Column(name = "from_node_id")
    @get:JsonSerialize(using = ToStringSerializer::class)
    val fromNodeId: Long

    /** 目标节点编号。 */
    @Column(name = "to_node_id")
    @get:JsonSerialize(using = ToStringSerializer::class)
    val toNodeId: Long

    /** 关系类型。 */
    @Column(name = "relation")
    val relation: String?
}
