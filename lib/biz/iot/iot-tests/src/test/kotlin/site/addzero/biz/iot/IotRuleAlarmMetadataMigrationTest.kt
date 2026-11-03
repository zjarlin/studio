package site.addzero.biz.iot
import site.addzero.iot.driver.*

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotRuleAlarmMetadataMigrationTest {
    @Test
    fun `场景规则和告警配置由完整元数据生成`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'iotSceneRule'")
        assertContains(sql, "'iotAlertConfig'")
        assertContains(sql, "\"path\":\"/iot/scene-rule\"")
        assertContains(sql, "\"path\":\"/iot/alert-config\"")
        assertContains(sql, "'List<site.addzero.biz.iot.rule.IotSceneRuleTrigger>'")
        assertContains(sql, "'List<site.addzero.biz.iot.rule.IotSceneRuleAction>'")
        assertContains(sql, "'iot_alert_config_scene_rule'")
        assertContains(sql, "'iot_alert_config_receive_user'")
        assertContains(sql, "'TIME_RANGE', 'DATETIME_RANGE'")
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260818_204000__iot_scene_rule_alert_config.sql"
