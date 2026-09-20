package site.addzero.biz.iot.driver

import site.addzero.iot.driver.OutboundFrame
import site.addzero.iot.driver.PayloadEncoding

data class DriverOutboundPreview(
    val channel: String,
    val payload: String,
    val payloadEncoding: PayloadEncoding,
    val attributes: Map<String, String>,
)
