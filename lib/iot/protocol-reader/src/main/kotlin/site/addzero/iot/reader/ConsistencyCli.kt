package site.addzero.iot.reader

/**
 * 多端读数一致性比对入口：
 * `java -cp <agent-classpath> site.addzero.iot.reader.ConsistencyCli <host> <port> <unitId> <fc:addr>[,<fc:addr>...] [dicsBaseUrl]`
 *
 * 同一批点位分别走裸 Modbus 报文和平台 PLC4X 协议栈；两个读端必须一致，才算平台读端可信。
 */
object ConsistencyCli {
    @JvmStatic
    fun main(args: Array<String>) {
        // 可选第 5 个参数：DICS 网络调试通道地址，例如 http://127.0.0.1:46180
        require(args.size >= 4) { "用法: <host> <port> <unitId> <fc:addr>[,<fc:addr>...]" }
        val points = args[3].split(',').filter(String::isNotBlank).map { text ->
            val (function, address) = text.trim().split(':', limit = 2)
            ProbePoint("r${function}_$address", function.toInt(), address.toInt())
        }
        val spec = ProbeSpec(args[0], args[1].toInt(), args[2].toInt(), points)
        println(ConsistencyFormat.render(ConsistencyProbe.compare(spec, args.getOrNull(4))))
    }
}

object ConsistencyFormat {
    fun render(report: ConsistencyReport): String = buildString {
        appendLine("目标 ${report.target}；读端 ${report.sources.joinToString()}；${if (report.consistent) "全部一致" else "存在差异"}")
        appendLine("点位\t功能码\t协议地址\t" + report.sources.joinToString("\t") + "\t结论")
        report.rows.forEach { row ->
            val cells = report.sources.map { source ->
                val value = row.values[source]
                if (value == null) row.errors[source] ?: row.quality[source] else value.toString()
            }
            // 逐列拼接，别把 list 的 toString 写进报告
            appendLine((listOf(row.identifier, row.functionCode.toString(), row.address.toString()) + cells + row.status).joinToString("\t"))
        }
    }
}
