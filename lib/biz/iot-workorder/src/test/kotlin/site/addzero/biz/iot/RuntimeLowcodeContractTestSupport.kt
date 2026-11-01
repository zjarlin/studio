package site.addzero.biz.iot
import site.addzero.iot.driver.*

import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationParser
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractSnapshot
import site.addzero.platform.lowcode.generator.toLowcodeRestContract

internal fun runtimeModelContract(modelCode: String): LowcodeRestContract =
    runtimeSnapshot.routes.getValue(modelCode).toLowcodeRestContract()

internal fun runtimeApiContract(contractCode: String): LowcodeRestContract =
    runtimeSnapshot.contracts.getValue(contractCode).toLowcodeRestContract()

internal fun runtimeMetadataSnapshot(): LowcodeRuntimeContractSnapshot = runtimeSnapshot

private val runtimeSnapshot by lazy {
    val resource = requireNotNull(
        LowcodeRuntimeContractMigrationParser::class.java.classLoader.getResourceAsStream(
            "db/migration/R__lowcode_runtime_contract_lib_biz_iot_workorder.sql",
        ),
    )
    resource.bufferedReader().use { reader -> LowcodeRuntimeContractMigrationParser.parse(reader.readText()) }
}
