package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.dto.UserImportCompletedNotification
import site.addzero.platform.core.AuthorizationException

val UserImportCompletedNotification.title: String
    get() = "用户导入完成"

val UserImportCompletedNotification.content: String
    get() = buildString {
        append("用户导入成功，共处理 ")
        append(importedUserCount)
        append(" 名用户")
        if (updateSupport) {
            append("，已允许更新已有用户")
        }
        append("。")
    }

val UserImportCompletedNotification.params: Map<String, String>
    get() = mapOf(
        "importedUserCount" to importedUserCount.toString(),
        "updateSupport" to updateSupport.toString(),
    )

internal fun userImportCompletedNotification(
    operatorUserId: Long?,
    tenantId: Long?,
    importedUserCount: Int,
    updateSupport: Boolean,
): UserImportCompletedNotification = UserImportCompletedNotification(
    operatorUserId = operatorUserId ?: throw AuthorizationException(),
    tenantId = tenantId,
    importedUserCount = importedUserCount,
    updateSupport = updateSupport,
)
