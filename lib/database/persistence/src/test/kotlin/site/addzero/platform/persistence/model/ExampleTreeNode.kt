package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Table

@Entity
@Table(name = "example_tree_node")
interface ExampleTreeNode : BaseEntity, BaseTreeNode<ExampleTreeNode>
