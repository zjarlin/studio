package site.addzero.biz.iot.assembly

import java.time.Instant

data class DeviceOperationInput(val requestKey: String, val expectedRevision: String, val key: String, val value: Any? = null)
data class DeviceOperationRecord(val id: String, val requestKey: String, val kind: String, val key: String, val state: String,
    val input: Any?, val result: Any?, val createdAt: Instant, val completedAt: Instant?)
internal data class ClaimedOperation(val record: DeviceOperationRecord, val created: Boolean)
