package site.addzero.platform.persistence.model

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.user.generated.entity.SystemDept
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.persistence.model.generated.entity.BaseAudit

class BaseAuditMetadataTest {
    @Test
    fun `maps audit users as associations without redundant id views`() {
        val type = ImmutableType.get(BaseAudit::class.java)
        val updater = type.props.getValue("updater")
        val creator = type.props.getValue("creator")

        assertTrue(updater.isAssociation(TargetLevel.ENTITY))
        assertTrue(creator.isAssociation(TargetLevel.ENTITY))
        assertEquals(SystemUser::class.java, updater.targetType.javaClass)
        assertEquals(SystemUser::class.java, creator.targetType.javaClass)
        assertFalse(type.props.containsKey("updaterId"))
        assertFalse(type.props.containsKey("creatorId"))
    }

    @Test
    fun `system department declares concrete self references`() {
        val type = ImmutableType.get(SystemDept::class.java)

        assertEquals(SystemDept::class.java, type.props.getValue("parent").targetType.javaClass)
        assertEquals(SystemDept::class.java, type.props.getValue("children").targetType.javaClass)
    }
}
