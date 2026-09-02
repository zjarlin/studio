package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class ContractListCommand(
    val featureId: Long? = null,
    val keyword: String? = null,
)

@Serializable
data class ContractCommand(
    val id: Long? = null,
    val featureId: Long,
    val contractCode: String,
    val name: String,
    val className: String,
    val path: String,
    val status: Int = 1,
    val version: Int = 1,
    val description: String? = null,
    val operations: List<CustomOperationCommand> = emptyList(),
    val agentExposure: AgentExposureCommand = AgentExposureCommand(),
)

@Serializable
data class ContractView(
    val id: Long,
    val featureId: Long,
    val featurePackageName: String,
    val contributorId: String,
    val contractCode: String,
    val name: String,
    val packageName: String,
    val className: String,
    val path: String,
    val status: Int,
    val version: Int,
    val description: String? = null,
    val operations: List<CustomOperationCommand> = emptyList(),
    val agentExposure: AgentExposureCommand = AgentExposureCommand(),
)

@Serializable
data class ContractPreview(
    val contractId: Long,
    val contractCode: String,
    val files: List<PreviewFile>,
)
