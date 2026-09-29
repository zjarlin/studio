package site.addzero.biz.site.common

import site.addzero.platform.core.ValidationException

/** 校验将要写入定长数据库列的文本。 */
internal fun requireTextLength(fieldName: String, value: String?, maxLength: Int) {
    if ((value?.trim()?.length ?: 0) > maxLength) {
        throw ValidationException("${fieldName}长度不能超过$maxLength")
    }
}
