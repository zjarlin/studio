package site.addzero.application.compiler

import site.addzero.deployment.compiler.LsiDeploymentPipeline

/** 持久化的应用选择，只保存无法从 Library 推导的内容。 */
data class LsiApplicationSpec(
    val schemaVersion: Int = CURRENT_APPLICATION_SCHEMA_VERSION,
    val identityMode: ApplicationIdentityMode = ApplicationIdentityMode.EXTERNAL_JWT,
    val libraryIds: List<Long> = emptyList(),
    val infrastructure: List<LsiInfrastructureSelection> = emptyList(),
    val configuration: List<LsiApplicationConfigEntry> = emptyList(),
    val pipeline: LsiDeploymentPipeline = LsiDeploymentPipeline(),
)

/** 持久化的 Library 定义。 */
data class LsiLibrarySpec(
    val schemaVersion: Int = CURRENT_LIBRARY_SCHEMA_VERSION,
    val description: String? = null,
    val dependency: String,
    val scanPackage: String,
    val packagePrefix: String,
    val kind: LibraryKind = LibraryKind.BUSINESS,
    val runtimeDependencies: List<String> = emptyList(),
    val supportedIdentityModes: Set<ApplicationIdentityMode> = ApplicationIdentityMode.entries.toSet(),
    val applicationSelectable: Boolean = true,
    val dataScope: ApplicationDataScopeDescriptor = ApplicationDataScopeDescriptor(),
)

/** Library 中的关系型功能目录；源码位置由根包前缀和功能编码确定。 */
data class LsiLibraryFeature(
    val id: Long,
    val libraryId: Long,
    val parentId: Long? = null,
    val featureCode: String,
    val name: String,
    val description: String? = null,
)

enum class LibraryKind {
    BUSINESS,
    BUILT_IN,
}

/** 带根实体身份的 Library，供应用解析和 Studio 展示。 */
data class LsiLibraryDefinition(
    val id: Long,
    val code: String,
    val displayName: String,
    val version: Int,
    val status: Int,
    val spec: LsiLibrarySpec,
    val features: List<LsiLibraryFeature> = emptyList(),
)

/** 从应用 Spec 与当前 Library 定义解析出的编译中间态，不持久化。 */
data class LsiApplicationDefinition(
    val schemaVersion: Int = CURRENT_APPLICATION_SCHEMA_VERSION,
    val applicationId: String,
    val displayName: String,
    val identityMode: ApplicationIdentityMode = ApplicationIdentityMode.EXTERNAL_JWT,
    val features: List<LsiApplicationFeature> = emptyList(),
    val modules: List<LsiApplicationModule> = emptyList(),
    val infrastructure: List<LsiInfrastructureSelection> = emptyList(),
    val configuration: List<LsiApplicationConfigEntry> = emptyList(),
    val pipeline: LsiDeploymentPipeline = LsiDeploymentPipeline(),
)

fun LsiApplicationSpec.resolve(
    applicationId: String,
    displayName: String,
    libraries: List<LsiLibraryDefinition>,
): LsiApplicationDefinition {
    val librariesById = libraries.associateBy(LsiLibraryDefinition::id)
    val selected = libraryIds.map { id ->
        requireNotNull(librariesById[id]) { "Library 不存在: $id" }
    }
    return LsiApplicationDefinition(
        applicationId = applicationId,
        displayName = displayName,
        identityMode = identityMode,
        features = selected.flatMap { library ->
            library.features.map { feature ->
                LsiApplicationFeature(
                    featureId = feature.id,
                    featureCode = feature.featureCode,
                    name = feature.name,
                    description = feature.description,
                    packageName = feature.packageName(library.spec),
                    targetModule = library.spec.dependency.toTargetModule(),
                )
            }
        },
        modules = selected.map { library ->
            LsiApplicationModule(
                id = library.code,
                dependency = library.spec.dependency,
                scanPackage = library.spec.scanPackage,
                runtimeDependencies = library.spec.runtimeDependencies,
            )
        },
        infrastructure = infrastructure,
        configuration = configuration,
        pipeline = pipeline,
    )
}

/** 由 Library 依赖坐标确定低代码目标模块。 */
fun LsiLibrarySpec.targetModule(): String = dependency.toTargetModule()

/** Library 根返回全部功能，功能节点只返回直接归属该 ID 的资源目录。 */
fun LsiLibraryDefinition.selectFeatures(featureId: Long?): List<LsiLibraryFeature> =
    featureId?.let { id ->
        listOf(features.singleOrNull { feature -> feature.id == id }
            ?: error("Library 功能目录不存在: $id"))
    } ?: features

/** 计算属性，不进入 Library 或资源的写入契约。 */
fun LsiLibraryFeature.packageName(spec: LsiLibrarySpec): String = "${spec.packagePrefix}.$featureCode"

/** 只有选择了业务模块的定义才会生成并运行应用壳。 */
fun LsiApplicationDefinition.hasApplicationRuntime(): Boolean = modules.isNotEmpty()

/** 应用解析用户身份的边界，不隐含具体身份中心实现。 */
enum class ApplicationIdentityMode {
    /** 只校验外部身份中心签发的 JWT，不在应用库维护用户和租户。 */
    EXTERNAL_JWT,

    /** 应用包含本地用户、租户和登录能力。 */
    LOCAL,
}

/** 应用内组织模型和契约的功能目录。 */
data class LsiApplicationFeature(
    val featureId: Long = 0,
    val featureCode: String,
    val name: String,
    val description: String? = null,
    val packageName: String,
    val targetModule: String,
    val modelCodes: List<String> = emptyList(),
    val dtoCodes: List<String> = emptyList(),
    val contractCodes: List<String> = emptyList(),
)

/** 编入应用发行物的业务模块。 */
data class LsiApplicationModule(
    val id: String,
    val dependency: String,
    val scanPackage: String,
    val runtimeDependencies: List<String> = emptyList(),
)

/** 基础设施能力及其实现选择。 */
data class LsiInfrastructureSelection(
    val capability: String,
    val providerId: String,
    val dependency: String,
)

/** 应用配置条目。 */
data class LsiApplicationConfigEntry(
    val path: String,
    val profile: ApplicationConfigProfile = ApplicationConfigProfile.COMMON,
    val source: ApplicationConfigSource,
    val value: String,
    val defaultValue: String? = null,
    val description: String? = null,
    val sensitive: Boolean = false,
)

/** 配置生效层级。 */
enum class ApplicationConfigProfile {
    COMMON,
    DEVELOPMENT,
    PRODUCTION,
}

/** 配置值来源。 */
enum class ApplicationConfigSource {
    LITERAL,
    ENVIRONMENT,
}

/** 判断应用标识能否安全用于目录、模块和网关路径。 */
fun isValidApplicationId(value: String): Boolean = APPLICATION_ID_PATTERN.matches(value)

const val CURRENT_APPLICATION_SCHEMA_VERSION = 4
const val CURRENT_LIBRARY_SCHEMA_VERSION = 3

private val APPLICATION_ID_PATTERN = Regex("[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?")

private fun String.toTargetModule(): String = when {
    startsWith("//") -> ":${removePrefix("//").replace('/', ':')}"
    else -> this
}
