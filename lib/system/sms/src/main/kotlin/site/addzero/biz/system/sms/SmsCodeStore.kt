package site.addzero.biz.system.sms

import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_BOUND
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_DAILY_LIMIT
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_DAILY_LIMIT_EXCEEDED
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_EXPIRED
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_EXPIRE_MINUTES
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_LENGTH
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_NOT_FOUND
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_SEND_INTERVAL_SECONDS
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_SEND_TOO_FAST
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_CODE_USED

import site.addzero.biz.system.sms.generated.entity.*
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.BusinessException
import java.security.SecureRandom
import java.time.LocalDateTime

/** 短信验证码场景。 */
enum class SmsCodeScene(
    val value: Int,
    val templateCode: String,
    val userType: Int,
) {
    MEMBER_LOGIN(1, "user-sms-login", 1),
    MEMBER_UPDATE_MOBILE(2, "user-update-mobile", 1),
    MEMBER_UPDATE_PASSWORD(3, "user-update-password", 1),
    MEMBER_RESET_PASSWORD(4, "user-reset-password", 1),
    ADMIN_LOGIN(21, "admin-sms-login", 2),
    ADMIN_REGISTER(22, "admin-sms-register", 2),
    ADMIN_RESET_PASSWORD(23, "admin-reset-password", 2),
    ;

    companion object {
        fun fromValue(value: Int?): SmsCodeScene? = entries.firstOrNull { scene -> scene.value == value }
    }
}

/** 短信验证码持久化操作。调用方负责提供 JDBC 事务边界。 */
interface SmsCodeStore {
    fun send(mobile: String, scene: SmsCodeScene, createIp: String)

    fun consume(mobile: String, code: String, scene: SmsCodeScene, usedIp: String)
}

/** 基于 Jimmer 的短信验证码存储。 */
@Single
class SmsCodeStoreImpl(
    private val sqlClient: KSqlClient,
    private val smsService: SmsService,
) : SmsCodeStore {
    override fun send(mobile: String, scene: SmsCodeScene, createIp: String) {
        val now = LocalDateTime.now()
        val lastCode = findLast(mobile)
        requireCanSend(lastCode, now)
        val todayIndex = if (lastCode?.createTime?.toLocalDate() == now.toLocalDate()) {
            lastCode.todayIndex + 1
        } else {
            1
        }
        val code = SECURE_RANDOM.nextInt(SMS_CODE_BOUND).toString().padStart(SMS_CODE_LENGTH, '0')
        sqlClient.save(
            AuthSmsCode {
                this.mobile = mobile
                this.code = code
                this.scene = scene.value
                this.createIp = createIp.take(MAX_IP_LENGTH)
                this.todayIndex = todayIndex
                used = false
            },
        ) {
            setMode(SaveMode.INSERT_ONLY)
        }
        smsService.sendIfTemplateExistsInCurrentTransaction(
            SmsLog {
                templateCode = scene.templateCode
                this.mobile = mobile
                templateParams = mapOf("code" to code)
                userType = scene.userType
            },
        )
    }

    override fun consume(
        mobile: String,
        code: String,
        scene: SmsCodeScene,
        usedIp: String,
    ) {
        val smsCode = findLast(mobile, code, scene.value)
            ?: throw BusinessException(SMS_CODE_NOT_FOUND, "验证码不存在")
        if (smsCode.createTime.plusMinutes(SMS_CODE_EXPIRE_MINUTES).isBefore(LocalDateTime.now())) {
            throw BusinessException(SMS_CODE_EXPIRED, "验证码已过期")
        }
        if (smsCode.used) {
            throw BusinessException(SMS_CODE_USED, "验证码已使用")
        }
        sqlClient.save(
            AuthSmsCode {
                id = smsCode.id
                used = true
                usedTime = LocalDateTime.now()
                this.usedIp = usedIp.take(MAX_IP_LENGTH)
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun requireCanSend(lastCode: AuthSmsCode?, now: LocalDateTime) {
        if (lastCode == null) {
            return
        }
        if (lastCode.createTime.plusSeconds(SMS_CODE_SEND_INTERVAL_SECONDS).isAfter(now)) {
            throw BusinessException(SMS_CODE_SEND_TOO_FAST, "短信发送过于频繁")
        }
        if (lastCode.createTime.toLocalDate() == now.toLocalDate() && lastCode.todayIndex >= SMS_CODE_DAILY_LIMIT) {
            throw BusinessException(SMS_CODE_DAILY_LIMIT_EXCEEDED, "超过每日短信发送数量")
        }
    }

    private fun findLast(
        mobile: String,
        code: String? = null,
        scene: Int? = null,
    ): AuthSmsCode? = sqlClient.createQuery(AuthSmsCode::class) {
        where(table.mobile eq mobile)
        code?.let { value -> where(table.code eq value) }
        scene?.let { value -> where(table.scene eq value) }
        orderBy(table.createTime.desc(), table.id.desc())
        select(table.fetch(SMS_CODE_FETCHER))
    }.execute().firstOrNull()
}

private const val MAX_IP_LENGTH = 15
private val SECURE_RANDOM = SecureRandom()
private val SMS_CODE_FETCHER: Fetcher<AuthSmsCode> = newFetcher(AuthSmsCode::class).by {
    allScalarFields()
}
