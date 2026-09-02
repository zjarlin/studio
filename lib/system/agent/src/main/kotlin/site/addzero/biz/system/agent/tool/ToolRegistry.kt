/*
 * 工具的请求级贡献、授权过滤、确认策略与注册表组装。
 */
package site.addzero.biz.system.agent.tool

import ai.koog.agents.core.tools.ToolRegistry
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.tool.generated.dto.AgentToolSet
import site.addzero.platform.plugin.Plugin
import site.addzero.platform.plugin.resolveEnabledPluginOrder

/** 工具在执行前是否必须获得调用方确认。 */
enum class AgentToolConfirmation {
    AUTO,
    REQUIRED,
}

/** 单个工具的权限、页面场景、确认与超时策略。 */
data class AgentToolPolicy(
    val requiredPermissions: Set<String> = emptySet(),
    val allowedScenes: Set<String> = emptySet(),
    val confirmation: AgentToolConfirmation = AgentToolConfirmation.AUTO,
    val timeoutMillis: Long = DEFAULT_TOOL_TIMEOUT_MILLIS,
) {
    init {
        require(timeoutMillis > 0) { "工具超时时间必须大于 0" }
    }
}

/** 每次工具组装和执行时使用的调用者、页面与会话上下文。 */
data class AgentExecutionContext(
    val actor: AgentActor,
    val pageContext: AgentResolvedContextSnapshot?,
    val responseId: String,
    val conversationId: String?,
)

/** 由 Koin 收集的 Koog 工具贡献者，按请求上下文创建工具实例。 */
interface ToolRegistryContributor : Plugin {
    fun contribute(context: AgentExecutionContext): AgentToolSet
}

/** 合并已启用贡献者并按请求声明、权限与场景筛选工具。 */
@Single
class ToolRegistryAssembler(
    private val contributors: List<ToolRegistryContributor>,
) {
    fun prepare(
        context: AgentExecutionContext,
        requestedToolNames: Set<String>,
    ): AgentToolSet {
        if (requestedToolNames.isEmpty()) {
            return AgentToolSet(ToolRegistry.EMPTY, emptyMap())
        }

        val toolsByName = linkedMapOf<String, RegisteredTool>()
        contributors.resolveEnabledPluginOrder().forEach { contributor ->
            val contribution = contributor.contribute(context)
            contribution.requireCompletePolicies(contributor.id)
            contribution.registry.tools.forEach { tool ->
                val previous = toolsByName.putIfAbsent(
                    tool.name,
                    RegisteredTool(tool, contribution.policies.getValue(tool.name), contributor.id),
                )
                check(previous == null) {
                    "Koog 工具名称重复: ${tool.name}，贡献者: ${previous?.contributorId}, ${contributor.id}"
                }
            }
        }

        val selected = toolsByName.values.filter { registered ->
            registered.tool.name in requestedToolNames && registered.policy.allows(context)
        }
        return AgentToolSet(
            registry = ToolRegistry { tools(selected.map(RegisteredTool::tool)) },
            policies = selected.associate { registered -> registered.tool.name to registered.policy },
        )
    }
}

private fun AgentToolSet.requireCompletePolicies(contributorId: String) {
    val toolNames = registry.tools.map { tool -> tool.name }.toSet()
    val policyNames = policies.keys
    check(toolNames == policyNames) {
        val missing = (toolNames - policyNames).sorted()
        val unknown = (policyNames - toolNames).sorted()
        "Koog 工具策略必须与 Registry 完全对应，贡献者: $contributorId，缺失: $missing，多余: $unknown"
    }
}

private fun AgentToolPolicy.allows(context: AgentExecutionContext): Boolean {
    if (requiredPermissions.any { required ->
            context.actor.permissions.none { granted -> required.isGrantedBy(granted) }
        }
    ) {
        return false
    }
    if (allowedScenes.isEmpty()) return true
    return context.pageContext?.scene in allowedScenes
}

private fun String.isGrantedBy(granted: String): Boolean {
    if (granted == GLOBAL_PERMISSION || granted == this) return true
    val separator = granted.indexOf(':')
    if (separator <= 0 || !granted.endsWith(RESOURCE_PERMISSION_SUFFIX)) return false
    val requiredSeparator = indexOf(':')
    if (requiredSeparator <= 0 || substring(0, requiredSeparator) != granted.substring(0, separator)) return false
    val requiredPath = substring(requiredSeparator + 1)
    val resourcePath = granted.substring(separator + 1)
        .removeSuffix(RESOURCE_PERMISSION_SUFFIX)
        .trimEnd('/')
    return requiredPath == resourcePath || requiredPath.startsWith("$resourcePath/")
}

private data class RegisteredTool(
    val tool: ai.koog.agents.core.tools.ToolBase<*, *>,
    val policy: AgentToolPolicy,
    val contributorId: String,
)

private const val DEFAULT_TOOL_TIMEOUT_MILLIS = 30_000L
private const val GLOBAL_PERMISSION = "*:*"
private const val RESOURCE_PERMISSION_SUFFIX = "/**"
