package site.addzero.biz.iot.alarm

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse

class IotPushRecipientMetadataMigrationTest {
    @Test
    fun `推送人仅保留通知所需的联系信息`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'iotPushRecipient'")
        assertContains(sql, "'name', '姓名'")
        assertContains(sql, "'email', '邮箱'")
        assertContains(sql, "'mobile', '手机号'")
        assertContains(sql, "'pushRecipients'")
        assertContains(sql, "'iot_alert_config_push_recipient'")
        assertContains(sql, "relation_code = 'receiveUsers'")
        assertFalse(sql.contains("sourceType"))
        assertFalse(sql.contains("externalUserId"))
    }

    @Test
    fun `业务迁移仅保留具备邮箱和手机号的旧接收人`() {
        val sql = Path.of(RUNTIME_MIGRATION_PATH).readText()

        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_push_recipient\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_alert_config_push_recipient\"")
        assertContains(sql, "NULLIF(TRIM(users.\"email\"), '') IS NOT NULL")
        assertContains(sql, "NULLIF(TRIM(users.\"mobile\"), '') IS NOT NULL")
        assertContains(sql, "  0,\n  users.\"status\"")
        assertFalse(sql.contains("users.\"deleted\""))
        assertContains(sql, "DROP TABLE \"iot_alert_config_receive_user\"")
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260903_153500__add_alarm_push_recipients.sql"
private const val RUNTIME_MIGRATION_PATH =
    "../iot-contracts/src/main/resources/db/migration/V20260903_154000__iot_alarm_push_recipients.sql"
