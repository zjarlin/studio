import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.sql.DriverManager
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption

// 打包边界夹具：验证内嵌 JVM、SQLite 文件和 renderer API 转发，不代替业务模块验收。
fun main() {
    Class.forName("org.sqlite.JDBC")
    val databaseUrl = requireNotNull(System.getenv("DB_JDBC_URL"))
    DriverManager.getConnection(databaseUrl).use { connection ->
        connection.createStatement().use { statement ->
            statement.execute("CREATE TABLE IF NOT EXISTS probe (id INTEGER PRIMARY KEY, marker TEXT NOT NULL)")
            statement.execute("INSERT OR IGNORE INTO probe VALUES (1, 'initial')")
        }
    }
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", System.getenv("PORT").toInt()), 0)
    server.createContext("/actuator/health") { exchange ->
        val body = "{\"status\":\"UP\"}".toByteArray()
        exchange.responseHeaders.set("Content-Type", "application/json")
        exchange.sendResponseHeaders(200, body.size.toLong())
        exchange.responseBody.use { it.write(body) }
    }
    server.createContext("/admin-api/probe") { exchange ->
        val marker = DriverManager.getConnection(databaseUrl).use { connection ->
            if (exchange.requestMethod == "POST") {
                connection.prepareStatement("UPDATE probe SET marker = ? WHERE id = 1").use { statement ->
                    statement.setString(1, exchange.requestBody.bufferedReader().readText())
                    statement.executeUpdate()
                }
            }
            connection.createStatement().use { statement ->
                statement.executeQuery("SELECT marker FROM probe WHERE id = 1").use { rows ->
                    check(rows.next())
                    rows.getString(1)
                }
            }
        }
        val body = marker.toByteArray()
        exchange.sendResponseHeaders(200, body.size.toLong())
        exchange.responseBody.use { it.write(body) }
    }
    Runtime.getRuntime().addShutdownHook(Thread { server.stop(0) })
    server.start()
    val readyFile = Path.of(requireNotNull(System.getenv("SIDECAR_READY_FILE")))
    val launchId = requireNotNull(System.getenv("SIDECAR_LAUNCH_ID"))
    require(launchId.matches(Regex("[a-f0-9]{32}")))
    val temporary = Files.createTempFile(readyFile.parent, ".ready-", ".tmp")
    val payload = """{"version":1,"launchId":"$launchId","pid":${ProcessHandle.current().pid()},"port":${server.address.port}}"""
    Files.writeString(temporary, payload)
    Files.move(temporary, readyFile, StandardCopyOption.ATOMIC_MOVE)
}
