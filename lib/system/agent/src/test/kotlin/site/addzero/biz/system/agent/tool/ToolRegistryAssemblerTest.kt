package site.addzero.biz.system.agent.tool

import ai.koog.agents.core.tools.SimpleTool
import ai.koog.agents.core.tools.ToolRegistry
import ai.koog.serialization.typeToken
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import org.koin.dsl.koinApplication
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.tool.generated.dto.AgentToolSet

class ToolRegistryAssemblerTest {
    @Test
    fun `creates request scoped tools and filters by permission and scene`() {
        val contributor = RequestScopedContributor()
        val assembler = ToolRegistryAssembler(listOf(contributor))

        val first = assembler.prepare(
            context = context(userId = 1, permissions = setOf("example:read"), scene = "example.detail"),
            requestedToolNames = setOf(TOOL_NAME),
        )
        val second = assembler.prepare(
            context = context(userId = 2, permissions = setOf("example:read"), scene = "example.detail"),
            requestedToolNames = setOf(TOOL_NAME),
        )

        assertEquals(listOf(TOOL_NAME), first.registry.tools.map { tool -> tool.name })
        assertEquals(
            "1",
            runBlocking { (first.registry.getTool(TOOL_NAME) as ActorTool).execute(ActorToolArgs("ignored")) },
        )
        assertEquals(
            "2",
            runBlocking { (second.registry.getTool(TOOL_NAME) as ActorTool).execute(ActorToolArgs("ignored")) },
        )
        assertNotSame(first.registry.getTool(TOOL_NAME), second.registry.getTool(TOOL_NAME))

        val denied = assembler.prepare(
            context = context(userId = 3, permissions = emptySet(), scene = "example.detail"),
            requestedToolNames = setOf(TOOL_NAME),
        )
        val wrongScene = assembler.prepare(
            context = context(userId = 4, permissions = setOf("example:read"), scene = "example.list"),
            requestedToolNames = setOf(TOOL_NAME),
        )
        assertEquals(emptyList<String>(), denied.registry.tools.map { tool -> tool.name })
        assertEquals(emptyList<String>(), wrongScene.registry.tools.map { tool -> tool.name })
    }

    @Test
    fun `rejects duplicate tool names before koog can silently merge them`() {
        val error = assertThrows(IllegalStateException::class.java) {
            ToolRegistryAssembler(
                listOf(RequestScopedContributor(), DuplicateContributor()),
            ).prepare(
                context = context(userId = 1, permissions = setOf("example:read"), scene = "example.detail"),
                requestedToolNames = setOf(TOOL_NAME),
            )
        }

        assertEquals(true, error.message.orEmpty().contains("Koog 工具名称重复"))
    }

    @Test
    fun `accepts global and REST resource permissions`() {
        val global = ToolRegistryAssembler(listOf(RequestScopedContributor())).prepare(
            context = context(userId = 1, permissions = setOf("*:*"), scene = "example.detail"),
            requestedToolNames = setOf(TOOL_NAME),
        )
        val rest = ToolRegistryAssembler(listOf(RestPermissionContributor())).prepare(
            context = context(userId = 1, permissions = setOf("GET:/example/**"), scene = null),
            requestedToolNames = setOf(REST_TOOL_NAME),
        )

        assertEquals(listOf(TOOL_NAME), global.registry.tools.map { tool -> tool.name })
        assertEquals(listOf(REST_TOOL_NAME), rest.registry.tools.map { tool -> tool.name })
    }

    @Test
    fun `rejects contributions whose policies do not match registry tools`() {
        val error = assertThrows(IllegalStateException::class.java) {
            ToolRegistryAssembler(listOf(MissingPolicyContributor())).prepare(
                context = context(userId = 1, permissions = emptySet(), scene = null),
                requestedToolNames = setOf(TOOL_NAME),
            )
        }

        assertEquals(true, error.message.orEmpty().contains("策略必须与 Registry 完全对应"))
    }

    @Test
    fun `koin aggregates contributors from independent feature modules`() {
        val application = koinApplication {
            modules(
                FirstFeatureTestModule().module(),
                SecondFeatureTestModule().module(),
                ToolHostTestModule().module(),
            )
        }
        try {
            val prepared = application.koin.get<ToolRegistryAssembler>().prepare(
                context = context(userId = 1, permissions = setOf("example:read"), scene = "example.detail"),
                requestedToolNames = setOf(TOOL_NAME, SECOND_TOOL_NAME),
            )

            assertEquals(listOf(TOOL_NAME, SECOND_TOOL_NAME), prepared.registry.tools.map { tool -> tool.name })
        } finally {
            application.close()
        }
    }

    private fun context(
        userId: Long,
        permissions: Set<String>,
        scene: String?,
    ): AgentExecutionContext = AgentExecutionContext(
        actor = AgentActor(userId = userId, tenantId = 8, permissions = permissions),
        pageContext = scene?.let { value ->
            AgentResolvedContextSnapshot(
                id = "ctx_test",
                scene = value,
                resourceRefs = emptyList(),
                draft = null,
                state = null,
            )
        },
        responseId = "resp_test",
        conversationId = "conv_test",
    )
}

private class RequestScopedContributor : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(ActorTool(context.actor.userId)) },
        policies = mapOf(
            TOOL_NAME to AgentToolPolicy(
                requiredPermissions = setOf("example:read"),
                allowedScenes = setOf("example.detail"),
            ),
        ),
    )
}

private class DuplicateContributor : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(ActorTool(context.actor.userId)) },
        policies = mapOf(TOOL_NAME to AgentToolPolicy()),
    )
}

private class MissingPolicyContributor : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(ActorTool(context.actor.userId)) },
        policies = emptyMap(),
    )
}

private class RestPermissionContributor : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(ActorTool(context.actor.userId, REST_TOOL_NAME)) },
        policies = mapOf(
            REST_TOOL_NAME to AgentToolPolicy(requiredPermissions = setOf("GET:/example/items/get")),
        ),
    )
}

private class SecondContributor : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(SecondTool()) },
        policies = mapOf(SECOND_TOOL_NAME to AgentToolPolicy()),
    )
}

@Serializable
private data class ActorToolArgs(val value: String)

private class ActorTool(
    private val userId: Long?,
    name: String = TOOL_NAME,
) : SimpleTool<ActorToolArgs>(
    argsType = typeToken<ActorToolArgs>(),
    name = name,
    description = "返回创建当前工具的用户标识",
) {
    override suspend fun execute(args: ActorToolArgs): String = userId.toString()
}

private class SecondTool : SimpleTool<ActorToolArgs>(
    argsType = typeToken<ActorToolArgs>(),
    name = SECOND_TOOL_NAME,
    description = "第二个功能模块提供的工具",
) {
    override suspend fun execute(args: ActorToolArgs): String = args.value
}

@Module
private class FirstFeatureTestModule {
    @Single(binds = [ToolRegistryContributor::class])
    fun contributor(): RequestScopedContributor = RequestScopedContributor()
}

@Module
private class SecondFeatureTestModule {
    @Single(binds = [ToolRegistryContributor::class])
    fun contributor(): SecondContributor = SecondContributor()
}

@Module
private class ToolHostTestModule {
    @Single
    fun assembler(contributors: List<ToolRegistryContributor>): ToolRegistryAssembler =
        ToolRegistryAssembler(contributors)
}

private const val TOOL_NAME = "example.lookup"
private const val REST_TOOL_NAME = "example.rest"
private const val SECOND_TOOL_NAME = "example.second"
