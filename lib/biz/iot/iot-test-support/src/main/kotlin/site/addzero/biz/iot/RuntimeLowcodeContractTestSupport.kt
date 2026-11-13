package site.addzero.biz.iot
import site.addzero.iot.driver.*

import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.contract.LowcodeRuntimeContractMigrationParser
import site.addzero.platform.lowcode.contract.LowcodeRuntimeContractSnapshot
import site.addzero.platform.lowcode.contract.toLowcodeRestContract

fun runtimeModelContract(modelCode: String): LowcodeRestContract =
    runtimeSnapshot.routes.getValue(modelCode).toLowcodeRestContract()

fun runtimeApiContract(contractCode: String): LowcodeRestContract =
    runtimeSnapshot.contracts.getValue(contractCode).toLowcodeRestContract()

fun runtimeMetadataSnapshot(): LowcodeRuntimeContractSnapshot = runtimeSnapshot

private val runtimeSnapshot by lazy {
    val resource = requireNotNull(
        LowcodeRuntimeContractMigrationParser::class.java.classLoader.getResourceAsStream(
            "db/migration/R__lowcode_runtime_contract_lib_biz_iot.sql",
        ),
    )
    resource.bufferedReader().use { reader -> LowcodeRuntimeContractMigrationParser.parse(reader.readText()) }
}
