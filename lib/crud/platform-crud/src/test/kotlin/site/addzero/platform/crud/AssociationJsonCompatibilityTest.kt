package site.addzero.platform.crud

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.web.platformObjectMapper

class AssociationJsonCompatibilityTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `legacy id input binds handwritten association and serializes compatible id`() {
        val child = mapper.readValue(
            """{"id":"1","parentId":"42"}""",
            HandwrittenChild::class.java,
        )

        assertEquals(42L, child.parent?.id)
        val output = mapper.readTree(mapper.writeValueAsString(child))
        assertEquals("42", output["parentId"].stringValue())
        assertEquals("42", output["parent"]["id"].stringValue())
    }

    @Test
    fun `compatibility does not add an id view to entity metadata`() {
        val properties = ImmutableType.get(HandwrittenChild::class.java).props

        assertTrue("parent" in properties)
        assertFalse("parentId" in properties)
    }

    @Test
    fun `serialization skips id alias when association is not loaded`() {
        val child = HandwrittenChild { id = 1L }

        val output = mapper.readTree(mapper.writeValueAsString(child))

        assertFalse(output.has("parent"))
        assertFalse(output.has("parentId"))
    }
}
