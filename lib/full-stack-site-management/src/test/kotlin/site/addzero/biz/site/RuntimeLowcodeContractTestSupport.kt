package site.addzero.biz.site

import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationParser
import site.addzero.platform.lowcode.generator.toLowcodeRestContract

internal fun runtimeModelContract(modelCode: String): LowcodeRestContract =
    runtimeSnapshot.routes.getValue(modelCode).toLowcodeRestContract()

internal fun runtimeApiContract(contractCode: String): LowcodeRestContract =
    runtimeSnapshot.contracts.getValue(contractCode).toLowcodeRestContract()

private val runtimeSnapshot by lazy {
    val loader = LowcodeRuntimeContractMigrationParser::class.java.classLoader
    // 同一功能包兼容独立仓库与嵌入式宿主的模块路径。
    val resource = listOf("lib_full_stack_site_management", "studio_lib_full_stack_site_management")
        .mapNotNull { module -> loader.getResource("db/migration/R__lowcode_runtime_contract_$module.sql") }
        .single()
    resource.openStream().bufferedReader().use { reader ->
        LowcodeRuntimeContractMigrationParser.parse(reader.readText())
    }
}
