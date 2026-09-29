package site.addzero.biz.site

import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationGenerator
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationParser
import site.addzero.platform.lowcode.generator.LowcodeSourceCompiler
import site.addzero.platform.lowcode.generator.toLowcodeRestContract

internal fun runtimeModelContract(modelCode: String): LowcodeRestContract =
    runtimeSnapshot.routes.getValue(modelCode).toLowcodeRestContract()

internal fun runtimeApiContract(contractCode: String): LowcodeRestContract =
    runtimeSnapshot.contracts.getValue(contractCode).toLowcodeRestContract()

private val runtimeSnapshot by lazy {
    val resource = requireNotNull(
        LowcodeRuntimeContractMigrationParser::class.java.classLoader.getResourceAsStream(
            "META-INF/code-studio/snapshots/$SITE_CONTRIBUTOR_ID.json",
        ),
    )
    val metadata = resource.bufferedReader().use { reader ->
        LowcodeMetadataSnapshots.decode(reader.readText()).metadata
    }
    val contributorModels = metadata.models.filter { model -> model.contributorId == SITE_CONTRIBUTOR_ID }
    val routes = LowcodeSourceCompiler.resolveRouteBindings(
        bindings = metadata.routeBindings.filter { binding -> binding.contributorId == SITE_CONTRIBUTOR_ID },
        models = metadata.models,
        modelsRequiringRoutes = contributorModels.filter { model -> model.routeConfig != null },
        dtoDefinitions = metadata.dtoDefinitions,
    ).map { binding -> binding.route }
    val contracts = metadata.contracts
        .filter { contract -> contract.contributorId == SITE_CONTRIBUTOR_ID }
        .map { contract ->
            LowcodeSourceCompiler.resolveContract(contract, metadata.models, metadata.dtoDefinitions)
        }
    val migration = LowcodeRuntimeContractMigrationGenerator.generate(
        targetModule = ":test:$SITE_CONTRIBUTOR_ID",
        routes = routes,
        contracts = contracts,
    )
    LowcodeRuntimeContractMigrationParser.parse(migration.content)
}

private const val SITE_CONTRIBUTOR_ID = "offcial"
