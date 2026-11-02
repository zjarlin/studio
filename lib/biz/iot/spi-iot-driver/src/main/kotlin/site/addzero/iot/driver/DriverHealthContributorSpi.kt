package site.addzero.iot.driver

import site.addzero.platform.plugin.Plugin
import tools.jackson.databind.JsonNode

interface DriverHealthContributorSpi : Plugin {
    val capabilityKeys: Set<String>

    suspend fun check(capabilityKey: String, config: JsonNode): DriverHealth
}
