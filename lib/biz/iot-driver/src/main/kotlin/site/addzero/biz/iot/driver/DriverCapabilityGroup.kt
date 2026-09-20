package site.addzero.biz.iot.driver

import site.addzero.iot.driver.DriverCapabilityDescriptor

data class DriverCapabilityGroup(
    val vendor: String,
    val count: Int,
    val capabilities: List<DriverCapabilityDescriptor>,
)
