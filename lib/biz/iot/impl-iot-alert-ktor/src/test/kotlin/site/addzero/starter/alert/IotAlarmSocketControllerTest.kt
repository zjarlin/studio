package site.addzero.starter.alert

import io.ktor.client.plugins.websocket.WebSockets as ClientWebSockets
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configurePlatformWeb
import kotlin.time.Duration.Companion.seconds

class IotAlarmSocketControllerTest {
    private val tokens = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
    private val config = object : IotAlarmSocketConfigSpi {
        override val tokenValidationEnabled = true
        override val developmentTenantId: Long? = null
    }

    private fun token(tenantId: Long): String = tokens.issue(
        LoginPrincipal(
            userId = 7,
            userType = 1,
            tenantId = tenantId,
            permissions = emptySet(),
            roles = emptySet(),
        ),
    ).accessToken

    @Test
    fun `订阅后收到本租户的告警事件帧`() = testApplication {
        val broadcaster = IotAlarmBroadcaster()
        application {
            configurePlatformWeb()
            routing {
                IotAlarmSocketController(broadcaster, tokens, config).install(this)
            }
        }
        val client = createClient { install(ClientWebSockets) }
        val accessToken = token(9)
        client.webSocket("/iot/alarm-ws?token=$accessToken") {
            send(Frame.Text("""{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}"""))
            val ack = expectTextFrame()
            assertEquals("iot.fault-alarm.subscribed", typeOf(ack))

            broadcaster.publish(
                IotAlarmEvent(
                    id = 42,
                    tenantId = 9,
                    eventType = IotAlarmEvent.CREATED,
                    alarmLevel = "5",
                    alarmStatus = "ACTIVE",
                    alarmType = "RULE_ENGINE",
                    triggerSource = "RULE_ENGINE",
                    alarmContent = "泵出口压力过高",
                ),
            )
            // 其它租户的告警不应该出现在这个会话里。
            broadcaster.publish(
                IotAlarmEvent(
                    id = 43,
                    tenantId = 10,
                    eventType = IotAlarmEvent.CREATED,
                    alarmLevel = "3",
                    alarmStatus = "ACTIVE",
                    alarmType = "RULE_ENGINE",
                    triggerSource = "RULE_ENGINE",
                ),
            )
            val frame = expectAlarmFrame()
            assertEquals(IotAlarmEvent.CREATED, frame.first)
            assertEquals(42L, frame.second)
        }
    }

    @Test
    fun `缺少令牌时拒绝连接`() = testApplication {
        val broadcaster = IotAlarmBroadcaster()
        application {
            configurePlatformWeb()
            routing {
                IotAlarmSocketController(broadcaster, tokens, config).install(this)
            }
        }
        val client = createClient { install(ClientWebSockets) }
        // 握手会先成功（101），随后服务端立即关闭；这里断言拿不到任何业务帧。
        client.webSocket("/iot/alarm-ws") {
            val frame = runCatching { withTimeout(5.seconds) { incoming.receive() } }.getOrNull()
            assertEquals(null, frame)
        }
    }

    @Test
    fun `开发环境关闭校验时伪造令牌按开发身份放行`() = testApplication {
        val broadcaster = IotAlarmBroadcaster()
        // 与 REST 保持一致：tokenValidation=false 时任何握手都当开发身份，开发端不会静默断连。
        val devConfig = object : IotAlarmSocketConfigSpi {
            override val tokenValidationEnabled = false
            override val developmentTenantId: Long? = 9
        }
        application {
            configurePlatformWeb()
            routing {
                IotAlarmSocketController(broadcaster, tokens, devConfig).install(this)
            }
        }
        val client = createClient { install(ClientWebSockets) }
        client.webSocket("/iot/alarm-ws?token=not-a-jwt") {
            send(Frame.Text("""{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}"""))
            assertEquals("iot.fault-alarm.subscribed", typeOf(expectTextFrame()))
        }
    }

    @Test
    fun `生产环境伪造令牌拒绝握手`() = testApplication {
        val broadcaster = IotAlarmBroadcaster()
        application {
            configurePlatformWeb()
            routing {
                IotAlarmSocketController(broadcaster, tokens, config).install(this)
            }
        }
        val client = createClient { install(ClientWebSockets) }
        client.webSocket("/iot/alarm-ws?token=not-a-jwt") {
            val frame = runCatching { withTimeout(5.seconds) { incoming.receive() } }.getOrNull()
            assertEquals(null, frame)
        }
    }

    @Test
    fun `开发环境无令牌时按开发身份订阅`() = testApplication {
        val broadcaster = IotAlarmBroadcaster()
        val devConfig = object : IotAlarmSocketConfigSpi {
            override val tokenValidationEnabled = false
            override val developmentTenantId: Long? = 9
        }
        application {
            configurePlatformWeb()
            routing {
                IotAlarmSocketController(broadcaster, tokens, devConfig).install(this)
            }
        }
        val client = createClient { install(ClientWebSockets) }
        client.webSocket("/iot/alarm-ws") {
            send(Frame.Text("""{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}"""))
            assertEquals("iot.fault-alarm.subscribed", typeOf(expectTextFrame()))
            broadcaster.publish(
                IotAlarmEvent(
                    id = 51,
                    tenantId = 9,
                    eventType = IotAlarmEvent.CREATED,
                    alarmLevel = "3",
                    alarmStatus = "ACTIVE",
                    alarmType = "RULE_ENGINE",
                    triggerSource = "RULE_ENGINE",
                ),
            )
            assertEquals(51L, expectAlarmFrame().second)
        }
    }

    private suspend fun DefaultClientWebSocketSession.expectTextFrame(): String =
        withTimeout(5.seconds) {
            val frame = incoming.receive() as Frame.Text
            frame.readText()
        }

    /** 一直读到本租户的 created 事件帧，返回 (type, id)。 */
    private suspend fun DefaultClientWebSocketSession.expectAlarmFrame(): Pair<String, Long> =
        withTimeout(5.seconds) {
            while (true) {
                val frame = incoming.receive() as? Frame.Text ?: continue
                val text = frame.readText()
                val root = runCatching { Json.parseToJsonElement(text).jsonObject }.getOrNull() ?: continue
                if (root["type"]?.jsonPrimitive?.content != "app-event") continue
                val content = root["content"]?.jsonPrimitive?.content ?: continue
                val body = runCatching { Json.parseToJsonElement(content).jsonObject }.getOrNull() ?: continue
                val type = body["type"]?.jsonPrimitive?.content ?: continue
                if (type != IotAlarmEvent.CREATED) continue
                val id = body["payload"]?.jsonObject?.get("id")?.jsonPrimitive?.content?.toLong()
                assertNotNull(id)
                return@withTimeout type to id
            }
            @Suppress("UNREACHABLE_CODE")
            error("unreachable")
        }

    private fun typeOf(frame: String): String? = runCatching {
        val root = Json.parseToJsonElement(frame).jsonObject
        Json.parseToJsonElement(root["content"]!!.jsonPrimitive.content).jsonObject["type"]?.jsonPrimitive?.content
    }.getOrNull()
}
