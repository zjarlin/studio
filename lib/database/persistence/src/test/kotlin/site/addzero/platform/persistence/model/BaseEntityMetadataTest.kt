package site.addzero.platform.persistence.model

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.Table
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.time.LocalDateTime

class BaseEntityMetadataTest {
    @Test
    fun exposesGeneratedJimmerMetadata() {
        val type = ImmutableType.get(BaseEntity::class.java)

        assertEquals("id", type.idProp.name)
        assertEquals(
            setOf("id", "createTime", "updateTime"),
            type.props.keys,
        )
    }

    @Test
    fun exposesComposableBaseModelMetadata() {
        val tenant = ImmutableType.get(BaseTenant::class.java)
        val namespace = ImmutableType.get(BaseNamespace::class.java)
        val node = ImmutableType.get(BaseNode::class.java)
        val deleted = ImmutableType.get(BaseDeleted::class.java)
        val version = ImmutableType.get(BaseVersion::class.java)

        assertEquals(setOf("tenantId"), tenant.props.keys)
        assertEquals(setOf("namespace"), namespace.props.keys)
        assertEquals(setOf("id", "name", "namespace", "nodeType"), node.props.keys)
        assertFalse(node.props.getValue("nodeType").isDiscriminator)
        assertTrue(deleted.props.getValue("deleted").isLogicalDeleted)
        assertTrue(version.props.getValue("version").isVersion)
    }

    @Test
    fun exposesInheritedNodeTypeToEntityRoot() {
        val type = ImmutableType.get(ExampleRelationNode::class.java)

        assertEquals(setOf("id", "name", "namespace", "nodeType"), type.props.keys)
        assertFalse(type.props.getValue("nodeType").isDiscriminator)
    }

    @Test
    fun exposesGenericNodeRelationMetadata() {
        val type = ImmutableType.get(BaseNodeRelation::class.java)

        assertEquals(
            setOf("id", "createTime", "updateTime", "graphId", "graphVersion", "fromNodeId", "toNodeId", "relation"),
            type.props.keys,
        )
        assertEquals("base_node_relation", BaseNodeRelation::class.java.getAnnotation(Table::class.java).name)
    }

    @Test
    fun exposesTransientTreePathsWithoutPersistenceColumns() {
        val type = ImmutableType.get(ExampleTreeNode::class.java)

        assertTrue(type.props.getValue("leafFlag").isFormula)
        assertTrue(type.props.getValue("breadcrumbs").isTransient)
        assertTrue(type.props.getValue("breadcrumbIds").isTransient)
    }

    @Test
    fun `服务端时间覆盖请求值并保留原创建时间`() {
        val interceptor = BaseCreateTimeDraftInterceptor()
        val requestTime = LocalDateTime.of(2000, 1, 1, 0, 0)
        val originalCreateTime = LocalDateTime.of(2020, 1, 1, 0, 0)
        val original = ExampleTenantRecordDraft.`$`.produce {
            createTime = originalCreateTime
        }
        val created = ExampleTenantRecordDraft.`$`.produce {
            createTime = requestTime
            interceptor.beforeSave(this, null)
            updateTime = requestTime
            BaseUpdateTimeDraftInterceptor().beforeSave(this, null)
        }
        val updated = ExampleTenantRecordDraft.`$`.produce(original) {
            createTime = requestTime
            interceptor.beforeSave(this, original)
        }

        assertEquals(listOf(BaseCreateTimeProps.CREATE_TIME), interceptor.dependencies())
        assertTrue(created.createTime > requestTime)
        assertTrue(created.updateTime!! > requestTime)
        assertEquals(originalCreateTime, updated.createTime)
    }
}
