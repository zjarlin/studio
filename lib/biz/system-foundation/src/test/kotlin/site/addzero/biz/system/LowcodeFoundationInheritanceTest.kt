package site.addzero.biz.system

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.dict.generated.entity.DictType
import site.addzero.platform.persistence.model.BaseDeleted

class LowcodeFoundationInheritanceTest {
    @Test
    fun `字典实体继承逻辑删除能力`() {
        val entityTypes = listOf(
            DictData::class.java,
            DictType::class.java,
        )

        assertTrue(entityTypes.all(BaseDeleted::class.java::isAssignableFrom))
        assertFalse(entityTypes.any { type -> type.declaredMethods.any { method -> method.name == "getDeleted" } })
    }
}
