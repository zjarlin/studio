package site.addzero.biz.system.mail.generated.service

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.mail.generated.constants.MailConstants.ADMIN_USER_TYPE
import site.addzero.biz.system.mail.generated.constants.MailConstants.COMMON_BUSINESS_ERROR
import site.addzero.biz.system.mail.generated.constants.MailConstants.ENABLED_STATUS
import site.addzero.biz.system.mail.generated.constants.MailConstants.MAIL_SEND_SUCCESS
import site.addzero.biz.system.mail.generated.constants.MailConstants.MAIL_TEMPLATE_NOT_FOUND

import site.addzero.biz.system.mail.generated.entity.*
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.system.mail.generated.service.MailTemplateService
import site.addzero.biz.system.mail.generated.dto.MailTemplateSendCommand
import site.addzero.biz.system.mail.generated.service.MailApplicationService
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.StoredFunctionExecutor
import site.addzero.platform.persistence.Transaction
import site.addzero.biz.system.user.generated.entity.SystemUser
import java.time.LocalDateTime
import java.util.UUID

@Single
class MailApplicationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val templateService: MailTemplateService,
    private val callContextProvider: CallContextProvider,
    private val functionExecutor: StoredFunctionExecutor,
) : MailApplicationService {
    override suspend fun findEnabledTemplates(): List<MailTemplate> =
        templateService.page(
            pageNo = 1,
            pageSize = -1,
            conditions = mapOf("status" to listOf(ENABLED_STATUS.toString())),
        ).list.reversed()

    override suspend fun createTestMailLog(request: MailTemplateSendCommand): Long =
        transaction {
            val context = callContextProvider.current
            val templateCode = request.templateCode.requiredTrim("模板编码不能为空")
            val template = sqlClient.createQuery(MailTemplate::class) {
                where(table.get<String>("code") eq templateCode)
                select(table.fetch(MAIL_TEMPLATE_ACCOUNT_FETCHER))
            }.execute().singleOrNull()
                ?: throw BusinessException(MAIL_TEMPLATE_NOT_FOUND, "邮件模板不存在")
            val account = template.account
            val recipients = (request.mails.orEmpty() + listOfNotNull(request.mail.optionalTrim()))
                .distinct()
            if (recipients.isEmpty()) {
                throw BusinessException(COMMON_BUSINESS_ERROR, "收件邮箱不能为空")
            }
            val params = request.templateParams.orEmpty()
                .mapValues { (_, value) -> value?.toString().orEmpty() }
            sqlClient.save(
                MailLog {
                    userId = context.userId
                    userType = ADMIN_USER_TYPE
                    toMails = recipients
                    ccMails = emptyList()
                    bccMails = emptyList()
                    this.account = account?.let { value -> MailAccount { id = value.id } }
                    fromMail = account?.mail
                    this.template = MailTemplate { id = template.id }
                    title = renderTemplate(template.title, params)
                    content = renderTemplate(template.content, params)
                    this.params = params
                    sendStatus = MAIL_SEND_SUCCESS
                    sendTime = LocalDateTime.now()
                    sendMessageId = "mail-${UUID.randomUUID()}"
                    sendException = null
                    creator = context.userId?.let { userId -> SystemUser { id = userId } }
                    updater = context.userId?.let { userId -> SystemUser { id = userId } }
                },
            ) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity.id
        }

    private fun renderTemplate(template: String, params: Map<String, String>): String =
        functionExecutor.invoke(
            functionCode = "mail.renderTemplate",
            arguments = mapOf("template" to template, "params" to params),
        ) as String
}

private fun String?.requiredTrim(message: String): String = optionalTrim() ?: throw ValidationException(message)

private val MAIL_TEMPLATE_ACCOUNT_FETCHER: Fetcher<MailTemplate> = newFetcher(MailTemplate::class).by {
    allScalarFields()
    account()
}
