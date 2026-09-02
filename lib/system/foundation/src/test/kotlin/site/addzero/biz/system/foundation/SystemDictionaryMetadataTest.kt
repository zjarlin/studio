package site.addzero.biz.system.foundation

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class SystemDictionaryMetadataTest {
    @Test
    fun `系统运行时字典进入 Studio 快照和迁移`() {
        val metadata = Path.of(METADATA_PATH).readText()
        val migration = Path.of(MIGRATION_PATH).readText()

        SYSTEM_DICTIONARY_CODES.forEach { code ->
            assertContains(metadata, "\"dictionaryCode\" : \"$code\"")
            assertContains(migration, "'$code'")
        }
        assertContains(metadata, "\"value\" : \"notice\"")
        assertContains(metadata, "\"value\" : \"announcement\"")
        assertContains(metadata, "\"value\" : \"false\"")
        assertContains(metadata, "\"value\" : \"true\"")
    }
}

private val SYSTEM_DICTIONARY_CODES = listOf(
    "common_status",
    "system_notice_level",
    "system_notice_publish_status",
    "system_notice_type",
    "system_sms_receive_status",
    "system_sms_send_status",
    "system_sms_template_type",
    "system_user_message_read_status",
    "system_user_message_type",
    "system_user_sex",
)

private const val METADATA_PATH = "src/main/lowcode-metadata/metadata.json"
private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260903_032000__system-foundation_runtime_dictionaries.sql"
