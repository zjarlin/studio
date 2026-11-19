package site.addzero.starter.alert

import io.ktor.server.application.ApplicationCall
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import io.ktor.websocket.send
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.platform.web.Controller
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.allowAnonymous
import java.util.concurrent.atomic.AtomicLong

/**
 * 告警实时推送 WebSocket。
 *
 * 把告警事件按租户过滤后，以 app-event 帧推给订阅会话。协议与现场故障告警通道一致，
 * 帧构造统一在 [IotAlarmFrames]，实时与断线补发共用同一格式：
 *
 * - 连接：`GET {apiPrefix}/iot/alarm-ws?token=<accessToken>&lastEventId=<outbox 游标>`
 *   （也接受 `Last-Event-ID` 请求头）
 * - 订阅：`{"type":"iot.fault-alarm.subscribe","content":"{\"subscribed\":true}"}`
 * - 心跳：文本 `ping` → `pong`
 * - 事件：`{"type":"app-event","content":"{\"topic\":...,\"type\":...,\"payload\":{...}}"}`
 *
 * 重连时先按 lastEventId 从 outbox 补发，再接入本节点热流；
 * 已补发过的序号在热流里跳过，保证跨节点不重不漏。令牌走查询参数，
 * 因为浏览器与桌面的 WebSocket 构造函数都无法设置 Authorization。
 */
@Single
class IotAlarmSocketController(
    private val broadcaster: IotAlarmBroadcaster,
    private val tokens: JwtTokenService,
    private val config: IotAlarmSocketConfigSpi,
    private val outbox: AlarmOutboxStore? = null,
) : Controller {
    override val routeKey = "/iot/alarm-ws"

    private val logger = LoggerFactory.getLogger(javaClass)

    override fun install(route: Route) {
        // 握手阶段没有 REST 方法语义，权限交给令牌校验；这里显式退出 REST 认证边界。
        route.route(routeKey) {
            allowAnonymous {
                webSocket("") {
                    val session = authenticate(call)
                    if (session == null) {
                        close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "缺少有效的访问令牌"))
                        return@webSocket
                    }
                    var subscribed = false
                    val lastSent = AtomicLong(lastEventId(call))
                    // 补发先于热流接入：这段事件可能来自其它节点，本节点热流里根本没有。
                    outbox?.let { store ->
                        store.since(lastSent.get(), session.tenantId).forEach { entry ->
                            send(Frame.Text(IotAlarmFrames.frameFromPayload(entry.payload)))
                            lastSent.updateAndGet { current -> maxOf(current, entry.id) }
                        }
                    }
                    val relay = launch {
                        broadcaster.events.collect { event ->
                            if (!subscribed || !event.belongsTo(session.tenantId)) return@collect
                            if (event.sequence > 0L && event.sequence <= lastSent.get()) return@collect
                            runCatching {
                                send(Frame.Text(IotAlarmFrames.frame(event)))
                                if (event.sequence > 0L) lastSent.updateAndGet { maxOf(it, event.sequence) }
                            }.onFailure { logger.debug("告警推送失败，连接可能已关闭", it) }
                        }
                    }
                    try {
                        for (frame in incoming) {
                            if (frame !is Frame.Text) continue
                            val text = frame.readText()
                            if (text == "ping") {
                                send("pong")
                                continue
                            }
                            val command = runCatching { parseCommand(text) }.getOrNull() ?: continue
                            if (command.type != IotAlarmFrames.SUBSCRIBE_TYPE) continue
                            subscribed = command.subscribed
                            send(Frame.Text(IotAlarmFrames.subscriptionFrame(subscribed)))
                        }
                    } finally {
                        relay.cancel()
                    }
                }
            }
        }
    }

    private fun lastEventId(call: ApplicationCall): Long =
        call.request.queryParameters["lastEventId"]?.toLongOrNull()
            ?: call.request.headers["Last-Event-ID"]?.toLongOrNull()
            ?: 0L

    private fun authenticate(call: ApplicationCall): Session? {
        val token: String? by call.request.queryParameters
        val accessToken = token?.takeIf(String::isNotBlank)
        val principal = accessToken?.let { runCatching { tokens.verifyAccessToken(it) }.getOrNull() }
        if (principal != null) return Session(principal.tenantId)
        // 生产环境必须持有效令牌：过期、伪造或缺令牌一律拒绝握手。
        if (config.tokenValidationEnabled) return null
        // 开发环境关闭令牌校验时按宿主开发身份放行（与 REST 完全一致）：
        // 本地常见令牌过期/换密钥，这里不再二次拦截，否则开发端会静默收不到推送。
        return Session(config.developmentTenantId)
    }

    private fun parseCommand(text: String): Command {
        val root = Json.parseToJsonElement(text).jsonObject
        val type = root["type"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val content = root["content"]?.jsonPrimitive?.contentOrNull
            ?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
        val subscribed = content?.get("subscribed")?.jsonPrimitive?.contentOrNull?.toBooleanStrictOrNull()
        return Command(type, subscribed ?: true)
    }

    private fun IotAlarmEvent.belongsTo(tenantId: Long?): Boolean =
        tenantId == null || this.tenantId == null || this.tenantId == tenantId

    private data class Session(val tenantId: Long?)

    private data class Command(val type: String, val subscribed: Boolean)
}
