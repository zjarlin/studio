package site.addzero.biz.system.sms

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.system.sms.generated.constants.SmsConstants.ENABLED_STATUS
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_RECEIVE_STATUS_INIT
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_SEND_STATUS_SUCCESS
import site.addzero.biz.system.sms.generated.constants.SmsConstants.SMS_TEMPLATE_NOT_EXISTS
import site.addzero.biz.system.sms.generated.entity.*
import site.addzero.biz.system.sms.generated.service.SmsChannelService
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction
import java.time.LocalDateTime
import java.util.UUID

@Single
class SmsService(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    channelService: SmsChannelService,
) {
    private val channelResponseFetcher: Fetcher<SmsChannel> =
        channelService.contract.createResponseFetcher(SmsChannel::class)

    suspend fun findEnabledChannels(): List<SmsChannel> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SmsChannel::class) {
            where(table.status eq ENABLED_STATUS)
            orderBy(table.id.asc())
            select(table.fetch(channelResponseFetcher))
        }.execute()
    }

    suspend fun send(command: SmsLog): Long = transaction {
        sendIfTemplateExistsInCurrentTransaction(command)
            ?: throw BusinessException(SMS_TEMPLATE_NOT_EXISTS, "短信模板不存在")
    }

    internal fun sendIfTemplateExistsInCurrentTransaction(command: SmsLog): Long? {
        val templateCode = command.templateCode.required("模板编码不能为空")
        val mobile = command.mobile.required("手机号不能为空")
        val template = findTemplate(templateCode) ?: return null
        val parameters = command.templateParams.orEmpty()
        val entity = SmsLog {
            channel = template.channel?.let { value -> SmsChannel { id = value.id } }
            channelCode = template.channel?.code
            this.template = SmsTemplate { id = template.id }
            this.templateCode = template.code
            templateType = template.type
            templateContent = template.content.render(parameters)
            templateParams = parameters
            apiTemplateId = template.apiTemplateId
            this.mobile = mobile
            userId = command.userId
            userType = command.userType
            sendStatus = SMS_SEND_STATUS_SUCCESS
            sendTime = LocalDateTime.now()
            apiSendCode = "OK"
            apiSendMsg = "仅记录发送日志"
            apiRequestId = UUID.randomUUID().toString()
            apiSerialNo = null
            receiveStatus = SMS_RECEIVE_STATUS_INIT
            receiveTime = null
            apiReceiveCode = null
            apiReceiveMsg = null
        }
        return sqlClient.save(entity) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity.id
    }

    private fun findTemplate(code: String): SmsTemplate? = sqlClient.createQuery(SmsTemplate::class) {
        where(table.code eq code)
        select(table.fetch(SMS_TEMPLATE_SEND_FETCHER))
    }.execute().firstOrNull()
}

private fun String?.required(message: String): String =
    this?.trim()?.takeIf(String::isNotEmpty) ?: throw ValidationException(message)

private fun String.render(parameters: Map<String, String>): String =
    parameters.entries.fold(this) { content, (key, value) ->
        content.replace("{$key}", value).replace("\${$key}", value)
    }

private val SMS_TEMPLATE_SEND_FETCHER = newFetcher(SmsTemplate::class).by {
    allScalarFields()
    channel {
        allScalarFields()
    }
}
