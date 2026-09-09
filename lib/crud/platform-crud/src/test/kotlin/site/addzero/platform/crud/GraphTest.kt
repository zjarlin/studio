package site.addzero.platform.crud

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.graph.assist.createsCycle
import site.addzero.platform.crud.graph.assist.filterTree
import site.addzero.platform.crud.graph.assist.toTree
import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation
import site.addzero.platform.persistence.model.BaseSort

class GraphTest {
    @Test
    fun `projects graph along adjacent node types`() {
        val graph = exampleGraph()

        val tree = graph.toTree(listOf("province", "city", "district"))

        assertEquals(listOf(1L), tree.map { item -> item.node.id })
        assertEquals(listOf(2L, 5L), tree.single().children.map { item -> item.node.id })
        assertEquals(listOf(3L), tree.single().children.first().children.map { item -> item.node.id })
        assertEquals(emptyList<Long>(), tree.single().children.last().children.map { item -> item.node.id })
    }

    @Test
    fun `complete tree keeps every multi-parent path`() {
        val graph = Graph(
            namespace = EXAMPLE_NAMESPACE,
            graphId = null,
            graphVersion = 1,
            nodes = listOf(
                ExampleNode(1, "category", EXAMPLE_NAMESPACE, "One"),
                ExampleNode(2, "category", EXAMPLE_NAMESPACE, "Two"),
                ExampleNode(3, "category", EXAMPLE_NAMESPACE, "Shared"),
            ),
            relations = listOf(relation(1, 1, 3), relation(2, 2, 3)),
        )

        val tree = graph.toTree()

        assertEquals(listOf(1L, 2L), tree.map { item -> item.node.id })
        assertEquals(listOf(3L), tree[0].children.map { item -> item.node.id })
        assertEquals(listOf(3L), tree[1].children.map { item -> item.node.id })
    }

    @Test
    fun `complete tree exposes a cyclic component once without recursion`() {
        val graph = Graph(
            namespace = EXAMPLE_NAMESPACE,
            graphId = null,
            graphVersion = 1,
            nodes = listOf(
                ExampleNode(1, "category", EXAMPLE_NAMESPACE, "One"),
                ExampleNode(2, "category", EXAMPLE_NAMESPACE, "Two"),
                ExampleNode(3, "category", EXAMPLE_NAMESPACE, "Three"),
            ),
            relations = listOf(relation(1, 1, 2), relation(2, 2, 3), relation(3, 3, 1)),
        )

        val tree = graph.toTree()

        assertEquals(listOf(1L), tree.map { item -> item.node.id })
        assertEquals(listOf(2L), tree.single().children.map { item -> item.node.id })
        assertEquals(listOf(3L), tree.single().children.single().children.map { item -> item.node.id })
        assertEquals(emptyList<Long>(), tree.single().children.single().children.single().children.map { it.node.id })
    }

    @Test
    fun `keyword keeps matching node ancestors`() {
        val tree = exampleGraph().toTree().filterTree("District")

        assertEquals(listOf(1L), tree.map { item -> item.node.id })
        assertEquals(listOf(2L, 3L), tree.single().children.map { item -> item.node.id })
        assertEquals(listOf(3L), tree.single().children.first().children.map { item -> item.node.id })
    }

    @Test
    fun `detects graph move cycles`() {
        val relations = listOf(relation(1, 1, 2), relation(2, 2, 3))

        assertEquals(true, relations.createsCycle(sourceId = 1, targetId = 3))
        assertEquals(false, relations.createsCycle(sourceId = 3, targetId = 1))
    }

    @Test
    fun `tree projection follows node sort at every level`() {
        val graph = Graph(
            namespace = EXAMPLE_NAMESPACE,
            graphId = null,
            graphVersion = 1,
            nodes = listOf(
                SortedExampleNode(1, "category", EXAMPLE_NAMESPACE, "Root B", 20),
                SortedExampleNode(2, "category", EXAMPLE_NAMESPACE, "Root A", 10),
                SortedExampleNode(3, "category", EXAMPLE_NAMESPACE, "Child B", 20),
                SortedExampleNode(4, "category", EXAMPLE_NAMESPACE, "Child A", 10),
            ),
            relations = listOf(relation(1, 2, 3), relation(2, 2, 4)),
        )

        val tree = graph.toTree()

        assertEquals(listOf(2L, 1L), tree.map { item -> item.node.id })
        assertEquals(listOf(4L, 3L), tree.first().children.map { item -> item.node.id })
    }
}

private data class ExampleNode(
    override val id: Long,
    override val nodeType: String,
    override val namespace: String?,
    override val name: String,
) : BaseNode

private data class SortedExampleNode(
    override val id: Long,
    override val nodeType: String,
    override val namespace: String?,
    override val name: String,
    override val sort: Int?,
) : BaseNode, BaseSort

private fun exampleGraph(): Graph<ExampleNode> = Graph(
    namespace = EXAMPLE_NAMESPACE,
    graphId = null,
    graphVersion = 1,
    nodes = listOf(
        ExampleNode(1, "province", EXAMPLE_NAMESPACE, "Province"),
        ExampleNode(2, "city", EXAMPLE_NAMESPACE, "City"),
        ExampleNode(3, "district", EXAMPLE_NAMESPACE, "District"),
        ExampleNode(5, "city", EXAMPLE_NAMESPACE, "Empty city"),
    ),
    relations = listOf(
        relation(1, 1, 2),
        relation(2, 2, 3),
        relation(3, 2, 3),
        relation(4, 1, 3),
        relation(5, 1, 5),
    ),
)

private fun relation(id: Long, fromNodeId: Long, toNodeId: Long): BaseNodeRelation = BaseNodeRelation {
    this.id = id
    graphVersion = 1
    this.fromNodeId = fromNodeId
    this.toNodeId = toNodeId
}

private const val EXAMPLE_NAMESPACE = "administrative-region"
