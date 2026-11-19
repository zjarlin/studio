package site.addzero.starter.alert

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import site.addzero.biz.iot.alarm.IotAlarmEvent

/** app-event 帧的唯一构造处：实时流与 outbox 补发必须生成完全相同的帧格式。 */
object IotAlarmFrames {
    const val TOPIC = "iot.fault-alarm"
    const val SUBSCRIBE_TYPE = "iot.fault-alarm.subscribe"
    const val SUBSCRIBED_TYPE = "iot.fault-alarm.subscribed"
    const val UNSUBSCRIBED_TYPE = "iot.fault-alarm.unsubscribed"

    fun frame(event: IotAlarmEvent): String = appEventFrame(eventBody(event))

    /** outbox 里存的是已经构造好的 content JSON，补发时直接套 app-event 外壳。 */
    fun frameFromPayload(payload: String): String = appEventFrame(runCatching {
        Json.parseToJsonElement(payload).jsonObject
    }.getOrNull() ?: buildJsonObject { put("payload", payload) })

    fun subscriptionFrame(subscribed: Boolean): String = appEventFrame(
        buildJsonObject {
            put("topic", TOPIC)
            put("type", if (subscribed) SUBSCRIBED_TYPE else UNSUBSCRIBED_TYPE)
            putJsonObject("payload") { put("subscribed", subscribed) }
        },
    )

    fun eventBody(event: IotAlarmEvent): JsonObject = buildJsonObject {
        put("topic", TOPIC)
        put("type", event.eventType)
        put("createdAt", event.alarmTime.orEmpty())
        putJsonObject("payload") {
            put("id", event.id)
            put("tenantId", event.tenantId)
            put("alarmLevel", event.alarmLevel)
            put("alarmStatus", event.alarmStatus)
            put("alarmType", event.alarmType)
            put("triggerSource", event.triggerSource)
            put("ruleCode", event.ruleCode)
            put("ruleName", event.ruleName)
            put("deviceId", event.deviceId)
            put("metricCode", event.metricCode)
            put("metricName", event.metricName)
            put("metricValue", event.metricValue)
            put("thresholdValue", event.thresholdValue)
            put("alarmContent", event.alarmContent)
            put("alarmTime", event.alarmTime)
            put("processStatus", event.processStatus)
        }
    }

    private fun appEventFrame(content: JsonObject): String = buildJsonObject {
        put("type", "app-event")
        put("content", Json.encodeToString(JsonObject.serializer(), content))
    }.toString()
}
