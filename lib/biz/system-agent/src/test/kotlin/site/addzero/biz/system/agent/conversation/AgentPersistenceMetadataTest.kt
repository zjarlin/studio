package site.addzero.biz.system.agent.conversation

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.ForeignKeyType
import org.babyfish.jimmer.sql.JoinColumn
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversationItem

class AgentPersistenceMetadataTest {
    @Test
    fun `required fake foreign key remains nullable for queries and required for input`() {
        val conversation = ImmutableType
            .get(StoredAgentConversationItem::class.java)
            .props
            .getValue("conversation")

        assertTrue(conversation.isNullable)
        assertTrue(conversation.isInputNotNull)
        assertEquals(
            ForeignKeyType.FAKE,
            conversation.getAnnotation(JoinColumn::class.java).foreignKeyType,
        )
    }
}
