package site.addzero.platform.crud

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class WriteContextPropertyTest {
    @Test
    fun `审计关联优先写入编号视图`() {
        val type = ImmutableType.get(WriteContextEntity::class.java)

        assertEquals("creator", type.writeContextProperty("creator")?.name)
        assertEquals("updater", type.writeContextProperty("updater")?.name)
    }
}
