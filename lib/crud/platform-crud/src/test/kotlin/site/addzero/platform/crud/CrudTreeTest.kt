package site.addzero.platform.crud

import org.babyfish.jimmer.Formula
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.ForeignKeyType
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.JoinColumn
import org.babyfish.jimmer.sql.ManyToOne
import org.babyfish.jimmer.sql.OneToMany
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.tree.assist.buildCrudTree
import site.addzero.platform.crud.tree.model.CrudTreeSpec

class CrudTreeTest {
    @Test
    fun `keeps ancestors when keyword matches a descendant`() {
        val root = CrudTreeNode {
            id = 1
            name = "根分类"
            sort = 20
            parent = null
        }
        val child = CrudTreeNode {
            id = 2
            name = "命中设备"
            sort = 10
            parent = CrudTreeNode { id = 1 }
        }
        val unrelatedRoot = CrudTreeNode {
            id = 3
            name = "其他分类"
            sort = 1
            parent = null
        }

        val tree = buildCrudTree(
            rows = listOf(child, unrelatedRoot, root),
            entityClass = CrudTreeNode::class,
            spec = CrudTreeSpec(),
            keyword = "命中",
        )

        assertEquals(listOf(1L), tree.map(CrudTreeNode::id))
        assertEquals(listOf(2L), tree.single().children.map(CrudTreeNode::id))
        assertFalse(tree.single().leafFlag)
        assertTrue(tree.single().children.single().leafFlag)
    }
}

@Entity
interface CrudTreeNode {
    @Id
    val id: Long

    val name: String

    val sort: Int?

    @ManyToOne
    @JoinColumn(name = "parent_id", foreignKeyType = ForeignKeyType.FAKE)
    val parent: CrudTreeNode?

    @OneToMany(mappedBy = "parent")
    val children: List<CrudTreeNode>

    @Formula(dependencies = ["children"])
    val leafFlag: Boolean
        get() = children.isEmpty()
}
