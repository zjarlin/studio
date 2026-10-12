package site.addzero.iot.gb28181

import java.io.StringReader
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory
import org.xml.sax.InputSource

/**
 * MANSCDP 载荷编解码。GB28181 的查询与响应都是这份 XML 方言：
 * 查询是 `<Query><CmdType>..</CmdType><SN>..</SN><DeviceID>..</DeviceID></Query>`，
 * 响应是 `<Response>` 包着同名 CmdType 与设备返回的元素。
 *
 * 用 JDK 自带的 DOM 解析器，不引入额外依赖；只做元素取值，不反序列化到对象。
 */
internal object Gb28181Manscdp {
    private val factory: DocumentBuilderFactory = DocumentBuilderFactory.newInstance().apply {
        // 外部实体不解析：设备响应来自网络，不能让它触发文件/网络读取。
        isNamespaceAware = false
        setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        setFeature("http://xml.org/sax/features/external-general-entities", false)
        setFeature("http://xml.org/sax/features/external-parameter-entities", false)
        isXIncludeAware = false
        isExpandEntityReferences = false
    }

    /** 构造一次查询报文。SN 由调用方递增，用于把响应与请求对上。 */
    fun query(cmdType: String, deviceId: String, sn: Int): String =
        "<?xml version=\"1.0\" encoding=\"GB2312\"?>\r\n" +
            "<Query>\r\n" +
            "<CmdType>$cmdType</CmdType>\r\n" +
            "<SN>$sn</SN>\r\n" +
            "<DeviceID>$deviceId</DeviceID>\r\n" +
            "</Query>"

    /** 解析响应；返回元素名到文本的映射（元素名原样保留大小写）。 */
    fun parseResponse(body: String): Map<String, String> {
        if (body.isBlank()) {
            throw IllegalArgumentException("GB28181 响应体为空")
        }
        val document = try {
            factory.newDocumentBuilder().parse(InputSource(StringReader(body)))
        } catch (error: Exception) {
            throw IllegalArgumentException("GB28181 响应不是合法 XML", error)
        }
        val root = document.documentElement ?: throw IllegalArgumentException("GB28181 响应缺少根元素")
        val values = LinkedHashMap<String, String>()
        val children = root.childNodes
        for (index in 0 until children.length) {
            val node = children.item(index)
            // 只取根的直接子元素：Catalog 的 Item 列表不参与点位映射。
            if (node.nodeType == org.w3c.dom.Node.ELEMENT_NODE) {
                values[node.nodeName] = node.textContent?.trim().orEmpty()
            }
        }
        return values
    }

    /** 按 GB28181 惯例做大小写不敏感取值，字段名允许写法差异。 */
    fun value(values: Map<String, String>, field: String): String? {
        values[field]?.let { return it }
        val wanted = field.lowercase(Locale.ROOT)
        return values.entries.firstOrNull { it.key.lowercase(Locale.ROOT) == wanted }?.value
    }
}
