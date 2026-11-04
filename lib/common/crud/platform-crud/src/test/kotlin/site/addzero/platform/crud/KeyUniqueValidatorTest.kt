package site.addzero.platform.crud

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.GeneratedValue
import org.babyfish.jimmer.sql.GenerationType
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.Key
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.entity.assist.loadedKeyGroups

class KeyUniqueValidatorTest {
    @Test
    fun `collects only complete nonblank key groups`() {
        val type = ImmutableType.get(UniqueEntity::class.java)

        val complete = UniqueEntity {
            code = "DEVICE-001"
            tenant = "TIANJIN"
        }.loadedKeyGroups(type)
        val incomplete = UniqueEntity {
            code = "DEVICE-001"
        }.loadedKeyGroups(type)
        val blank = UniqueEntity {
            code = " "
            tenant = "TIANJIN"
        }.loadedKeyGroups(type)

        assertEquals(1, complete.size)
        assertEquals("businessKey", complete.single().name)
        assertEquals(
            mapOf("code" to "DEVICE-001", "tenant" to "TIANJIN"),
            complete.single().values.mapKeys { (property, _) -> property.name },
        )
        assertTrue(incomplete.isEmpty())
        assertTrue(blank.isEmpty())
    }
}

@Entity
interface UniqueEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    val id: Long

    @Key(group = "businessKey")
    val code: String

    @Key(group = "businessKey")
    val tenant: String
}
