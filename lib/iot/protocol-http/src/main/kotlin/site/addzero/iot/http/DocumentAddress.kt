package site.addzero.iot.http

import site.addzero.iot.device.DeviceReading
import tools.jackson.core.JsonPointer
import tools.jackson.databind.ObjectMapper
import java.net.URI
import java.time.Instant
import javax.xml.XMLConstants
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element
import org.w3c.dom.Document

internal data class DocumentAddress(val resource: URI, val selector: String, val mtconnect: Boolean) {
    companion object {
        fun parse(address: String, settings: HttpSettings): DocumentAddress {
            val path = URI.create(address.substringBefore('#'))
            require(!path.isAbsolute && path.rawAuthority == null && path.rawFragment == null) { "点位资源须位于当前设备，不能引用其它服务器" }
            val selector = address.substringAfter('#', "")
            if (settings.mtconnect) {
                val parts = selector.split('/')
                require(parts.size == 2 && parts.all { it.isNotBlank() }) { "MTConnect 点位须为 设备 UUID/数据项 ID:类型" }
                require(parts[1].substringAfterLast(':', "STRING") in setOf("STRING", "LONG", "DOUBLE", "BOOLEAN")) { "MTConnect 值类型不支持" }
            } else {
                require(selector.isEmpty() || selector.startsWith('/')) { "JSON Pointer 须为空或以 / 开头" }
                JsonPointer.compile(selector)
            }
            return DocumentAddress(settings.endpoint.resolve(path), selector, settings.mtconnect)
        }
    }
}

internal class DeviceDocument(private val payload: ByteArray, private val mtconnect: Boolean) {
    private val mapper = ObjectMapper()
    private val json by lazy { runCatching { mapper.readTree(payload) } }
    private val xml by lazy { runCatching { parseStreams() } }

    // 成功和失败都按本轮文档保存解析结果，坏文档不会为每个点位重复解析。
    private fun parseStreams(): Document {
        // 固定使用 JDK 的安全解析器，避免宿主其它依赖的旧 JAXP provider 覆盖所需安全选项。
        val factory = DocumentBuilderFactory.newDefaultInstance()
        factory.isNamespaceAware = true
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true)
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "")
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "")
        val builder = factory.newDocumentBuilder()
        val document = builder.parse(payload.inputStream())
        val root = document.documentElement
        require(root.localName == "MTConnectStreams" &&
            root.namespaceURI.orEmpty().startsWith("urn:mtconnect.org:MTConnectStreams:")) { "响应不是 MTConnect Streams 文档" }
        return document
    }

    fun read(key: String, selector: String, receivedAt: Long): DeviceReading = try {
        if (mtconnect) {
            readStream(key, selector)
        } else {
            val node = requireNotNull(json.getOrThrow()).at(JsonPointer.compile(selector))
            require(!node.isMissingNode && !node.isNull) { "响应缺少配置字段" }
            val value = mapper.convertValue(node, Any::class.java)
            require(value !is Double || value.isFinite()) { "设备返回非有限数值" }
            DeviceReading(key, value, "OK", receivedAt)
        }
    } catch (error: Exception) {
        DeviceReading(key, null, "INVALID_DATA", error = "文档或点位值不合法：${error.javaClass.simpleName}")
    }

    private fun readStream(key: String, selector: String): DeviceReading {
        val identity = selector.split('/')
        val itemId = identity[1].substringBeforeLast(':', identity[1])
        val devices = xml.getOrThrow().getElementsByTagNameNS("*", "DeviceStream")
        val device = (0 until devices.length).map { devices.item(it) as Element }.single { it.getAttribute("uuid") == identity[0] }
        val nodes = device.getElementsByTagNameNS("*", "*")
        val node = (0 until nodes.length).map { nodes.item(it) as Element }.single { it.getAttribute("dataItemId") == itemId }
        val time = node.getAttribute("timestamp").takeIf(String::isNotBlank)?.let { Instant.parse(it).toEpochMilli() }
        val text = node.textContent.trim()
        if (text == "UNAVAILABLE") {
            return DeviceReading(key, null, "NO_DATA", time, "设备数据项不可用")
        }
        val value: Any = when (identity[1].substringAfterLast(':', "STRING")) {
            "LONG" -> text.toLong()
            "DOUBLE" -> text.toDouble().also { require(it.isFinite()) }
            "BOOLEAN" -> text.lowercase().toBooleanStrict()
            else -> text
        }
        return DeviceReading(key, value, "OK", time)
    }
}
