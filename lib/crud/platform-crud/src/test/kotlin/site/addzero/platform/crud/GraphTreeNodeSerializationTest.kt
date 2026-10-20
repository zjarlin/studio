package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.graph.assist.toTree
import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation
import site.addzero.platform.web.platformObjectMapper

/**
 * 树接口的历史契约是「节点字段平铺 + children」。
 *
 * 前端 el-tree 直接读 `id` / `name`，一旦退化成 `{ node: {...}, children: [...] }`
 * 分类树会整体空白，因此这里锁定序列化形状。
 */
class GraphTreeNodeSerializationTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `tree response flattens node fields and keeps children`() {
        val graph = Graph(
            namespace = EXAMPLE_TREE_NAMESPACE,
            graphId = null,
            graphVersion = 1,
            nodes = listOf(
                SerializedCategory { id = 1; name = "根分类"; namespace = EXAMPLE_TREE_NAMESPACE; nodeType = "GROUP" },
                SerializedCategory { id = 2; name = "子分类"; namespace = EXAMPLE_TREE_NAMESPACE; nodeType = "GROUP" },
            ),
            relations = listOf(
                BaseNodeRelation {
                    id = 10
                    graphVersion = 1
                    fromNodeId = 1
                    toNodeId = 2
                    relation = "contains"
                },
            ),
        )

        val json = mapper.readTree(mapper.writeValueAsString(graph.toTree()))

        val root = json[0]
        assertFalse(root.has("node"), "节点字段必须平铺，不能再包一层 node")
        assertEquals("1", root["id"].asString())
        assertEquals("根分类", root["name"].asString())
        assertEquals("GROUP", root["nodeType"].asString())
        val child = root["children"][0]
        assertEquals("2", child["id"].asString())
        assertEquals("子分类", child["name"].asString())
        assertEquals(0, child["children"].size())
    }

    @Test
    fun `node id keeps string form to avoid browser precision loss`() {
        val graph = Graph(
            namespace = EXAMPLE_TREE_NAMESPACE,
            graphId = null,
            graphVersion = 1,
            nodes = listOf(
                SerializedCategory { id = 2109229665416445952; name = "大编号分类"; namespace = EXAMPLE_TREE_NAMESPACE; nodeType = "GROUP" },
            ),
            relations = emptyList(),
        )

        val json = mapper.readTree(mapper.writeValueAsString(graph.toTree()))

        assertEquals("2109229665416445952", json[0]["id"].asString())
    }
}

private const val EXAMPLE_TREE_NAMESPACE = "iot"

/** 分类树测试实体：与业务分类一样是 Jimmer 不可变节点。 */
@Entity
interface SerializedCategory : BaseNode
