package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class StudioClientConfig(
    val contributorId: String,
    val applicationId: String? = null,
    val displayName: String,
    val apiBaseUrl: String,
    val openApiPath: String,
    val editableContributorId: String,
    val capabilities: Set<String>,
    val hostApplication: StudioHostApplicationView? = null,
)

@Serializable
data class StudioHostApplicationView(
    val profile: String,
    val identityMode: String,
    val environments: List<StudioHostEnvironmentView>,
)

@Serializable
data class StudioHostEnvironmentView(
    val id: String,
    val active: Boolean,
    val editable: Boolean,
    val configuration: List<StudioHostConfigEntryView>,
)

@Serializable
data class StudioHostConfigEntryView(
    val path: String,
    val value: String? = null,
    val sensitive: Boolean = false,
    val environmentVariable: String,
    val configured: Boolean,
)

@Serializable
data class StudioHostApplicationUpdateCommand(
    val environment: String,
    val values: Map<String, String>,
)

@Serializable
data class MetadataContributorSummary(
    val id: String,
    val requires: List<String> = emptyList(),
    val editable: Boolean,
)

@Serializable
enum class StudioWorkspace {
    LIBRARY,
    AGENT,
    API,
}

/**
 * 管理员放行额外可编辑 contributor 的整集替换命令。
 * 空集合表示撤销全部额外授权，只保留宿主自身。
 */
@Serializable
data class MetadataEditorGrantCommand(
    val contributorIds: List<String> = emptyList(),
)

@Serializable
data class MetadataEditorGrantView(
    val contributorIds: List<String> = emptyList(),
    /** 由宿主配置提供的默认放行集合，只读展示，不能在这里撤销。 */
    val configuredContributorIds: List<String> = emptyList(),
)
