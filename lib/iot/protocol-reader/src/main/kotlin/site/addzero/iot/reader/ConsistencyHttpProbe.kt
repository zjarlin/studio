package site.addzero.iot.reader

import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.charset.StandardCharsets
import java.time.Duration

/**
 * 通过 DICS 的「网络调试助手」HTTP 通道读同一批点位的读端。
 *
 * DICS 采集走的是它自己的 `okm-device-biz` 传输层，与 iot-platform 的 PLC4X 完全独立；
 * 两端对同一设备、同一批寄存器读出同样的值，才算多端一致。
 * 该通道是 DICS 后台自带的回环接口（`/api/v1/net-tools`），只在同机或内网使用。
 */
class DicsNetToolsProbe(
    private val baseUrl: String = DICS_DEFAULT_BASE_URL,
    private val timeoutMillis: Int = 3000,
) {
    companion object {
        const val SOURCE = "dics"
        const val DICS_DEFAULT_BASE_URL = "http://127.0.0.1:46180"
        private const val API = "/api/v1/net-tools"

        /** 点位命令的十六进制：MBAP(事务号 1、协议 0) + Unit + FC + 起始地址 + 数量。 */
        fun requestFrame(unitId: Int, functionCode: Int, address: Int): String {
            val pdu = byteArrayOf(functionCode.toByte(), high(address), low(address), 0, 1)
            val head = byteArrayOf(0, 1, 0, 0, high(pdu.size + 1), low(pdu.size + 1), unitId.toByte())
            return (head + pdu).joinToString("") { "%02x".format(it) }
        }

        /** 解析十六进制应答；异常码或长度不足返回 null，由调用方记为坏质量而不是 0。 */
        fun parseResponse(hex: String): Int? {
            // 兼容 DICS 回显的空格分隔与「连写」两种十六进制格式
            val compact = hex.filterNot(Char::isWhitespace)
            if (compact.length < 18 || compact.length % 2 != 0) return null
            return parseFrame(compact.chunked(2).map { it.toInt(16) })
        }

        private fun parseFrame(bytes: List<Int>): Int? {
            if (bytes.size < 9) return null
            if (bytes[2] != 0 || bytes[3] != 0) return null
            val function = bytes[7]
            if (function and 0x80 != 0) return null
            val byteCount = bytes[8]
            // 字节数必须与 PDU 实际长度对应；异常应答（function|0x80 + 异常码）已在上面挡掉
            if (bytes.size < 9 + byteCount) return null
            return when (function) {
                1, 2 -> bytes[9] and 1
                3, 4 -> if (byteCount >= 2) (bytes[9] shl 8) or bytes[10] else null
                else -> null
            }
        }

        private fun high(value: Int): Byte = (value ushr 8).toByte()
        private fun low(value: Int): Byte = value.toByte()
    }

    fun read(spec: ProbeSpec): List<ProbeReading> {
        val client = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(timeoutMillis.toLong())).build()
        val connectionId = "tcp:${spec.host}:${spec.port}"
        connect(client, spec)
        return try {
            // DICS 的 /net/send 只回执「已发送」，收到的字节从 WebSocket 的 hex_data 下发
            DicsSocket(webSocketUri(connectionId), timeoutMillis).use { socket ->
                spec.points.map { point ->
                    try {
                        val value = exchange(client, socket, spec, connectionId, point)
                        ProbeReading(point.identifier, point.functionCode, point.address, value, "OK", SOURCE)
                    } catch (error: Exception) {
                        ProbeReading(
                            point.identifier, point.functionCode, point.address, null, "BAD", SOURCE,
                            error.message ?: error.javaClass.simpleName,
                        )
                    }
                }
            }
        } finally {
            runCatching { post(client, "$baseUrl$API/net/disconnect/${encode(connectionId)}", "{}") }
        }
    }

    private fun exchange(client: HttpClient, socket: DicsSocket, spec: ProbeSpec, connectionId: String, point: ProbePoint): Int {
        val unit = point.unitId ?: spec.unitId
        val request = requestFrame(unit, point.functionCode, point.address)
        socket.discardPending()
        post(client, "$baseUrl$API/net/send/${encode(connectionId)}", """{"data":"$request","format":"hex"}""")
        val deadline = System.currentTimeMillis() + timeoutMillis
        while (System.currentTimeMillis() < deadline) {
            val hex = socket.nextFrame(deadline - System.currentTimeMillis()) ?: break
            val bytes = hex.filterNot(Char::isWhitespace).chunked(2).map { it.toInt(16) }
            // 同一条连接上可能混着上一帧的迟到应答，按 MBAP 事务号配对
            if (bytes.size < 2 || ((bytes[0] shl 8) or bytes[1]) != 1) continue
            val value = parseFrame(bytes)
            checkNotNull(value) { "DICS 应答不可用: $hex" }
            return value
        }
        throw java.util.concurrent.TimeoutException("DICS 未在 ${timeoutMillis}ms 内返回读数")
    }

    private fun connect(client: HttpClient, spec: ProbeSpec) {
        val body = """{"mode":"client","protocol":"tcp","host":"${spec.host}","port":${spec.port}}"""
        val response = post(client, "$baseUrl$API/net/connect", body)
        check("\"success\":true" in response) { "DICS 建立连接失败: ${response.take(200)}" }
    }

    private fun exchange(client: HttpClient, spec: ProbeSpec, connectionId: String, point: ProbePoint): Int {
        val unit = point.unitId ?: spec.unitId
        val frame = requestFrame(unit, point.functionCode, point.address)
        val body = """{"data":"$frame","format":"hex"}"""
        val response = post(client, "$baseUrl$API/net/send/${encode(connectionId)}", body)
        val value = parseResponse(response)
        checkNotNull(value) { "DICS 应答不可用: ${response.take(160)}" }
        return value
    }

    private fun post(client: HttpClient, url: String, body: String): String {
        val request = HttpRequest.newBuilder(URI.create(url))
            .timeout(Duration.ofMillis(timeoutMillis.toLong()))
            .header("content-type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build()
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        check(response.statusCode() in 200..299) { "DICS HTTP ${response.statusCode()}: ${response.body().take(160)}" }
        return response.body()
    }

    private fun encode(value: String) = URLEncoder.encode(value, StandardCharsets.UTF_8)

    private fun webSocketUri(connectionId: String): URI {
        val http = URI.create(baseUrl)
        val scheme = if (http.scheme == "https") "wss" else "ws"
        return URI.create("$scheme://${http.authority}/ws/net-tools/net/${encode(connectionId)}")
    }
}

/**
 * DICS 网络调试 WebSocket 的接收端：服务端把收到的字节按 `{"type":"data","hex_data":...}` 下发，
 * 心跳/状态消息直接忽略。只保留本读端需要的推送。
 */
private class DicsSocket(uri: URI, timeoutMillis: Int) : AutoCloseable {
    private val frames = java.util.concurrent.LinkedBlockingDeque<String>()
    private val client = HttpClient.newHttpClient()
    private val socket = client.newWebSocketBuilder()
        .connectTimeout(Duration.ofMillis(timeoutMillis.toLong()))
        .buildAsync(uri, Collector(frames))
        .get(timeoutMillis.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)

    /** 发请求前清掉迟到的旧应答，避免上一帧被错配成本帧读数。 */
    fun discardPending() {
        frames.clear()
    }

    /** 取下一帧十六进制数据；超时返回 null。 */
    fun nextFrame(remainingMillis: Long): String? =
        frames.poll(remainingMillis.coerceAtLeast(1), java.util.concurrent.TimeUnit.MILLISECONDS)

    override fun close() {
        runCatching { socket.sendClose(java.net.http.WebSocket.NORMAL_CLOSURE, "done").join() }
        runCatching { socket.abort() }
    }

    private class Collector(private val frames: java.util.concurrent.LinkedBlockingDeque<String>) : java.net.http.WebSocket.Listener {
        private val buffer = StringBuilder()

        override fun onText(webSocket: java.net.http.WebSocket, data: CharSequence, last: Boolean): java.util.concurrent.CompletionStage<*> {
            buffer.append(data)
            if (!last) return java.util.concurrent.CompletableFuture.completedFuture(null)
            val payload = buffer.toString().also { buffer.setLength(0) }
            // {"type":"data",...,"hex_data":"00 01 ..."}：不做通用 JSON 解析，只取需要的两个字段
            if ("\"type\":\"data\"" in payload || "\"type\": \"data\"" in payload) {
                Regex("\"hex_data\"\\s*:\\s*\"([0-9a-fA-F\\s]+)\"").find(payload)?.groupValues?.get(1)
                    ?.let(frames::offerLast)
            }
            webSocket.request(1)
            return java.util.concurrent.CompletableFuture.completedFuture(null)
        }

        override fun onError(webSocket: java.net.http.WebSocket, error: Throwable) {
            webSocket.abort()
        }
    }
}
