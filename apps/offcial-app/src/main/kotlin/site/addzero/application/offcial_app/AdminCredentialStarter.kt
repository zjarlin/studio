package site.addzero.application.offcial_app

import com.zaxxer.hikari.HikariDataSource
import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter
import java.sql.Connection

/** 在数据库迁移完成后，用宿主配置覆盖内置管理员的凭据。 */
@Named("adminCredentialStarter")
@Single
class AdminCredentialStarter(
    private val config: ApplicationConfig,
    private val dataSource: HikariDataSource,
) : AppStarter {
    override val order: Int
        get() = ADMIN_CREDENTIAL_STARTER_ORDER

    override val dependsOn = setOf(DatabaseStarter::class)

    override fun install(target: Application) {
        val passwordHash = requireBcryptHash(
            config.propertyOrNull(ADMIN_PASSWORD_HASH_PATH)?.getString().orEmpty(),
        )
        dataSource.connection.use { connection ->
            synchronizeAdminCredential(connection, passwordHash)
        }
    }
}

internal fun requireBcryptHash(value: String): String {
    val normalized = value.trim()
    require(BCRYPT_HASH_PATTERN.matches(normalized)) {
        "配置 $ADMIN_PASSWORD_HASH_PATH 必须是有效的 BCrypt 摘要"
    }
    return normalized
}

internal fun synchronizeAdminCredential(
    connection: Connection,
    passwordHash: String,
) {
    val updatedRows = connection.prepareStatement(ADMIN_PASSWORD_UPDATE_SQL).use { statement ->
        statement.setString(1, passwordHash)
        statement.setLong(2, ADMIN_USER_ID)
        statement.setString(3, ADMIN_USERNAME)
        statement.executeUpdate()
    }
    check(updatedRows == 1) {
        "内置管理员凭据同步失败：未找到唯一的 admin(id=1) 账号"
    }
}

internal const val ADMIN_CREDENTIAL_STARTER_ORDER = 15
internal const val ADMIN_PASSWORD_HASH_PATH = "app.admin.passwordHash"
internal const val ADMIN_PASSWORD_UPDATE_SQL =
    "UPDATE \"system_users\" SET \"password\" = ?, \"update_time\" = CURRENT_TIMESTAMP " +
        "WHERE \"id\" = ? AND \"username\" = ?"

private const val ADMIN_USER_ID = 1L
private const val ADMIN_USERNAME = "admin"
private val BCRYPT_HASH_PATTERN = Regex("""^\$2[aby]\$(0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$""")
