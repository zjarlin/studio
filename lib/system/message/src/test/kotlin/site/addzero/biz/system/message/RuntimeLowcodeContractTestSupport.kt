package site.addzero.biz.system.message

import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationParser
import site.addzero.platform.lowcode.generator.toLowcodeRestContract

internal fun runtimeModelContract(modelCode: String): LowcodeRestContract =
    runtimeSnapshot.routes.getValue(modelCode).toLowcodeRestContract()

private val runtimeSnapshot by lazy {
    val resource = requireNotNull(
        LowcodeRuntimeContractMigrationParser::class.java.classLoader.getResourceAsStream(
            "db/migration/R__lowcode_runtime_contract_lib_biz_system_message.sql",
        ),
    )
    resource.bufferedReader().use { reader -> LowcodeRuntimeContractMigrationParser.parse(reader.readText()) }
}
