package site.addzero.biz.system.foundation

import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.biz.system.dict.generated.dictionaries.DictionaryCatalog
import site.addzero.platform.lowcode.StoredDictionaryLookup

class SystemDictionaryMetadataTest {
    @Test
    fun `系统字典编译为离线可读的运行时目录`() {
        val expected = mapOf(
            StoredDictionaryLookup("common_status", "0") to "关闭",
            StoredDictionaryLookup("system_notice_level", "0") to "普通",
            StoredDictionaryLookup("system_notice_publish_status", "0") to "未发布",
            StoredDictionaryLookup("system_notice_type", "notice") to "通知",
            StoredDictionaryLookup("system_notice_type", "announcement") to "公告",
            StoredDictionaryLookup("system_sms_receive_status", "0") to "等待结果",
            StoredDictionaryLookup("system_sms_send_status", "0") to "初始化",
            StoredDictionaryLookup("system_sms_template_type", "1") to "验证码",
            StoredDictionaryLookup("system_user_message_read_status", "false") to "未读",
            StoredDictionaryLookup("system_user_message_read_status", "true") to "已读",
            StoredDictionaryLookup("system_user_message_type", "notice") to "通知",
            StoredDictionaryLookup("system_user_sex", "1") to "男",
        )

        assertEquals(expected, DictionaryCatalog().findLabels(expected.keys))
    }
}
