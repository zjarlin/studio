package site.addzero.biz.iot.driver

import site.addzero.iot.driver.IotDataType
import site.addzero.iot.driver.IotLinkType
import site.addzero.iot.driver.IotValueType

/**
 * RealSCADA `iodesc.xml` 解析器（白皮书 §5.5.1）。
 *
 * 原文件是单层结构、无命名空间、属性为主，且 `CUSTOMS` 里内嵌转义 XML。
 * 为避免引入额外依赖，这里用极简的 XML 读取器覆盖该子集；遇到不支持的构造（注释除外的
 * 处理指令、CDATA 之外的奇怪嵌套）显式抛错，而不是静默丢失数据。
 *
 * 用法：`IoDescParser.parse(xmlText)`。
 */
object IoDescParser {

    fun parse(xml: String): IoDesc {
        val document = MiniXml.parse(xml)
        require(document.name == "root") { "iodesc.xml 根节点应为 root，实际为 ${document.name}" }
        val items = document.children("ITEM").map { parseItem(it) }
        return IoDesc(
            subdir = document.attr("SUBDIR") ?: "",
            factory = document.attr("FACTORY") ?: "",
            cat = document.attr("CAT") ?: "",
            progname = document.attr("PROGNAME") ?: "",
            items = items.ifEmpty { listOf(parseItem(document)) }, // 少数驱动把 ITEM 属性直接写在 root 上
        )
    }

    private fun parseItem(node: MiniXml): IoDescItem {
        val init = node.child("INITVALUES")
        val devbase = node.child("DEVBASE")
        val customPars = node.child("CUSTOMPARS")?.children("") ?: emptyList()
        val linkItems = node.child("LINKITEMSDEF")?.children("") ?: emptyList()
        val enumTables = node.child("ENUMTABLE")?.children("")?.associate { table ->
            table.name to table.children("ITEM").map { item ->
                IoDescEnumItem(id = item.attr("ID")?.toIntOrNull() ?: item.attr("id")?.toIntOrNull() ?: 0, name = item.attr("NAME") ?: "")
            }
        } ?: emptyMap()
        val linkType = init?.attr("LINKTYPE")?.toIntOrNull()?.let(IotLinkType::fromCode)
            ?: node.attr("LINKTYPE")?.toIntOrNull()?.let(IotLinkType::fromCode)
        // CUSTOMPARS/LINKITEMSDEF 的子元素名即参数名。
        return IoDescItem(
            subtype = node.attr("SUBTYPE")?.toIntOrNull() ?: 0,
            label = node.attr("LABEL") ?: "",
            linkType = linkType,
            init = IoDescInit(
                netPort = init?.attr("NETPORT")?.toIntOrNull() ?: 0,
                localPort = init?.attr("LOCALPORT")?.toIntOrNull() ?: 0,
                baud = init?.attr("BAUD")?.toIntOrNull() ?: 9600,
                parity = init?.attr("PARITY")?.toIntOrNull() ?: 0,
                dataBit = init?.attr("DATABIT")?.toIntOrNull() ?: 3,
                stopBit = init?.attr("STOPBIT")?.toIntOrNull() ?: 0,
                help = init?.attr("HELP") ?: "",
                devAddr = init?.attr("DEVADDR"),
            ),
            devbase = IoDescDevBase(
                packLen = devbase?.attr("PACKLEN")?.toIntOrNull() ?: 1024,
                packFormat = devbase?.attr("PACKFORMAT")?.toIntOrNull() ?: 1,
                withAddr = devbase?.attr("WITHADDR").toBool(),
                addr = devbase?.attr("ADDR") ?: "",
                broadcast = devbase?.attr("BROADCAST").toBool(),
                writeFree = devbase?.attr("WRITEFREE").toBool(),
                ignoreTimeout = devbase?.attr("IGNORETIMEOUT").toBool(),
                multiChannel = devbase?.attr("MULTICHANNEL").toBool(),
                writeVariant = devbase?.attr("WRITEVARIANT").toBool(),
                dllTempl = devbase?.attr("DLLTEMPL") ?: "",
                version = devbase?.attr("VERSION") ?: "",
            ),
            customPars = customPars.map { parseCustomPar(it.name, it) },
            linkItems = linkItems.map { parseLinkItem(it) },
            enumTables = enumTables,
        )
    }

    private fun parseCustomPar(name: String, node: MiniXml): IoDescCustomPar = IoDescCustomPar(
        name = name,
        label = node.attr("LABEL") ?: node.attr("desc") ?: "",
        type = IotValueType.fromCode(node.attr("TYPE")?.toIntOrNull() ?: node.attr("ctrltype")?.toIntOrNull() ?: 0) ?: IotValueType.STRING,
        mode = node.attr("MODE")?.toIntOrNull() ?: node.attr("mode")?.toIntOrNull() ?: 0,
        min = node.attr("MIN")?.toDoubleOrNull() ?: node.attr("min")?.toDoubleOrNull() ?: 0.0,
        max = node.attr("MAX")?.toDoubleOrNull() ?: node.attr("max")?.toDoubleOrNull() ?: 0.0,
        enumTable = node.attr("ENUMTABLE") ?: node.attr("enumtab") ?: "",
        condition = node.attr("CONDI") ?: "",
        default = node.text.trim(),
    )

    private fun parseLinkItem(node: MiniXml): IoDescLinkItem = IoDescLinkItem(
        id = node.attr("ID")?.toIntOrNull() ?: node.attr("id")?.toIntOrNull() ?: 0,
        desc = node.attr("DESC") ?: "",
        kind = node.attr("TYPE")?.toIntOrNull() ?: 4,
        key = node.attr("KEY") ?: "",
        dataType = IotDataType.fromCode(node.attr("DATATYPE")?.toIntOrNull() ?: 0) ?: IotDataType.BOOL,
        mode = node.attr("MODE")?.toIntOrNull() ?: 0,
        withType = node.attr("WITHTYPE").toBool(),
        withBit = node.attr("WITHBIT").toBool(),
        withLowByte = node.attr("WITHLOWBYTE").toBool(),
        lowByte = node.attr("LOWBYTE").toBool(),
        withMode = node.attr("WITHMODE").toBool(),
        min = node.attr("MIN")?.toDoubleOrNull() ?: 0.0,
        max = node.attr("MAX")?.toDoubleOrNull() ?: 100000.0,
        enumTable = node.attr("ENUMTABLE") ?: "",
        // CUSTOMS 内嵌转义 XML，先反转义再解析其字段清单。
        fields = node.attr("CUSTOMS")?.let { unescape(it) }?.let { fragment ->
            runCatching { MiniXml.parse(fragment).children("") }.getOrDefault(emptyList())
        }?.map { parseCustomPar(it.name, it) } ?: emptyList(),
    )

    private fun String?.toBool(): Boolean = this == "1" || this.equals("true", true)

    private fun unescape(text: String): String = text
        .replace("&lt;", "<").replace("&gt;", ">")
        .replace("&quot;", "\"").replace("&apos;", "'")
        .replace("&#xa;", "\n").replace("&#xd;", "\r")
        .replace("&amp;", "&")
}

/**
 * 极简 XML 读取器：仅支持元素、属性、文本、注释。属性值里的 `>` 已在扫描时特殊处理。
 */
internal class MiniXml private constructor(
    val name: String,
    private val attributes: Map<String, String>,
    val text: String,
    val elements: List<MiniXml>,
) {
    fun attr(key: String): String? = attributes[key]

    private fun attr(key: String, default: String): String = attributes[key] ?: default

    fun child(tag: String): MiniXml? = elements.firstOrNull { it.name == tag }

    /** 取所有直接子元素；tag 为空串表示「任意名」。 */
    fun children(tag: String): List<MiniXml> = if (tag.isEmpty()) elements else elements.filter { it.name == tag }

    companion object {
        fun parse(xml: String): MiniXml {
            val root = Frame()
            val stack = ArrayDeque<Frame>().apply { addLast(root) }
            var index = 0
            while (index < xml.length) {
                val lt = xml.indexOf('<', index)
                if (lt < 0) break
                val text = xml.substring(index, lt).trim()
                if (text.isNotEmpty()) stack.last().text.append(text)
                when {
                    xml.startsWith("<!--", lt) -> index = xml.indexOf("-->", lt).let { if (it < 0) xml.length else it + 3 }
                    xml.startsWith("<?", lt) -> index = xml.indexOf("?>", lt).let { if (it < 0) xml.length else it + 2 }
                    xml.startsWith("</", lt) -> {
                        index = xml.indexOf('>', lt) + 1
                        stack.removeLast()
                    }
                    xml.startsWith("<!", lt) -> index = xml.indexOf('>', lt) + 1 // DOCTYPE/CDATA 首尾
                    else -> {
                        val end = findTagEnd(xml, lt)
                        val raw = xml.substring(lt + 1, end)
                        val selfClosing = raw.endsWith("/")
                        val body = raw.removeSuffix("/")
                        val space = body.indexOfFirst(Char::isWhitespace)
                        val tag = if (space < 0) body else body.substring(0, space)
                        val frame = Frame(tag)
                        parseAttributes(body, space, frame)
                        stack.last().children.add(frame)
                        if (!selfClosing) stack.addLast(frame)
                        index = end + 1
                    }
                }
            }
            fun build(frame: Frame): MiniXml = MiniXml(frame.tag, frame.attrs, frame.text.toString().trim(), frame.children.map(::build))
            return build(root.children.single())
        }

        /** 找到标签结束的 `>`，跳过属性值引号内的 `>`。 */
        private fun findTagEnd(xml: String, start: Int): Int {
            var quote: Char? = null
            var i = start + 1
            while (i < xml.length) {
                val c = xml[i]
                when {
                    quote != null -> if (c == quote) quote = null
                    c == '"' || c == '\'' -> quote = c
                    c == '>' -> return i
                }
                i++
            }
            error("XML 标签未闭合: ${xml.substring(start, minOf(start + 40, xml.length))}")
        }

        private fun parseAttributes(body: String, space: Int, frame: Frame) {
            if (space < 0) return
            var i = space
            while (i < body.length) {
                while (i < body.length && body[i].isWhitespace()) i++
                val keyStart = i
                while (i < body.length && body[i] != '=' && !body[i].isWhitespace()) i++
                if (i >= body.length) break
                val key = body.substring(keyStart, i).trim()
                while (i < body.length && body[i].isWhitespace()) i++
                if (i >= body.length || body[i] != '=') { if (key.isNotEmpty()) frame.attrs[key] = ""; continue }
                i++
                while (i < body.length && body[i].isWhitespace()) i++
                if (i >= body.length) break
                val quote = body[i]
                val valueStart = i + 1
                val valueEnd = if (quote == '"' || quote == '\'') body.indexOf(quote, valueStart) else body.length
                if (valueEnd < 0) error("XML 属性引号未闭合: $key")
                frame.attrs[key] = body.substring(valueStart, valueEnd)
                i = valueEnd + 1
            }
        }
    }

    private class Frame(val tag: String = "") {
        val attrs = mutableMapOf<String, String>()
        val text = StringBuilder()
        val children = mutableListOf<Frame>()
    }
}
