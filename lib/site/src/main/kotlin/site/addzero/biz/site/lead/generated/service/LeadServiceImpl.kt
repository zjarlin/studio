package site.addzero.biz.site.lead.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.koin.core.annotation.Single
import site.addzero.biz.site.common.requireTextLength
import site.addzero.biz.site.lead.generated.dto.ContactLeadInput
import site.addzero.biz.site.lead.generated.dto.DemoBookingInput
import site.addzero.biz.site.lead.generated.dto.LeadSubmitOutput
import site.addzero.biz.site.lead.generated.entity.ContactLead
import site.addzero.biz.site.lead.generated.entity.DemoBooking
import site.addzero.biz.site.lead.generated.service.LeadSubmissionService
import site.addzero.platform.core.ValidationException
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * 线索功能中无法从元数据安全推导的公开提交流程。
 */
@Single
class LeadServiceImpl(
    private val sqlClient: KSqlClient,
) : LeadSubmissionService {
    /** 提交联系线索。 */
    override suspend fun submitContact(request: ContactLeadInput, ip: String?, userAgent: String?): LeadSubmitOutput =
        withContext(Dispatchers.IO) {
            request.validate(ip, userAgent)
            val now = LocalDateTime.now()
            val entity = ContactLead {
                name = request.name.trim()
                company = null
                phone = request.phone.trim()
                email = null
                message = request.message.trim()
                source = CONTACT_PAGE_SOURCE
                this.ip = ip.clean()
                this.userAgent = userAgent.clean()
                status = NEW_STATUS
                remark = null
                createTime = now
                updateTime = now
            }
            val saved = sqlClient.save(entity, SaveMode.INSERT_ONLY).modifiedEntity
            LeadSubmitOutput(saved.id, saved.createTime.toString())
        }

    /** 提交演示预约。 */
    override suspend fun submitDemo(request: DemoBookingInput, ip: String?, userAgent: String?): LeadSubmitOutput =
        withContext(Dispatchers.IO) {
            request.validate(ip, userAgent)
            val now = LocalDateTime.now()
            val preferredDate = request.preferredDate.clean()?.let { value ->
                runCatching { LocalDate.parse(value) }
                    .getOrElse { throw ValidationException("预约日期格式不正确") }
            }
            val entity = DemoBooking {
                name = request.name.trim()
                company = request.company.trim()
                phone = request.phone.trim()
                email = request.email.clean()
                this.preferredDate = preferredDate
                preferredWindow = request.preferredWindow.clean()
                topic = request.topic.clean()
                message = request.message.clean()
                source = request.source.clean() ?: DEMO_BOOKING_SOURCE
                this.ip = ip.clean()
                this.userAgent = userAgent.clean()
                status = NEW_STATUS
                remark = null
                createTime = now
                updateTime = now
            }
            val saved = sqlClient.save(entity, SaveMode.INSERT_ONLY).modifiedEntity
            LeadSubmitOutput(saved.id, saved.createTime.toString())
        }
}

private fun ContactLeadInput.validate(ip: String?, userAgent: String?) {
    validateNameAndPhone(name, phone)
    if (message.isBlank()) {
        throw ValidationException("咨询内容不能为空")
    }
    requireTextLength("咨询内容", message, MAX_MESSAGE_LENGTH)
    validateRequestMetadata(ip, userAgent)
}

private fun DemoBookingInput.validate(ip: String?, userAgent: String?) {
    validateIdentity(name, company, phone)
    requireTextLength("联系邮箱", email, 128)
    requireTextLength("期望时间段", preferredWindow, 32)
    requireTextLength("演示主题", topic, 128)
    requireTextLength("线索来源", source, 64)
    validateRequestMetadata(ip, userAgent)
}

private fun validateIdentity(name: String, company: String, phone: String) {
    validateNameAndPhone(name, phone)
    if (company.isBlank()) {
        throw ValidationException("公司不能为空")
    }
    requireTextLength("公司", company, 128)
}

private fun validateNameAndPhone(name: String, phone: String) {
    if (name.isBlank()) {
        throw ValidationException("联系人不能为空")
    }
    requireTextLength("联系人", name, 64)
    if (!phone.matches(MOBILE_PATTERN)) {
        throw ValidationException("手机号格式不正确")
    }
}

private fun validateRequestMetadata(ip: String?, userAgent: String?) {
    requireTextLength("客户端地址", ip, 64)
    requireTextLength("客户端标识", userAgent, 512)
}

private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)

private const val CONTACT_PAGE_SOURCE = "contact-page"
private const val DEMO_BOOKING_SOURCE = "demo-booking"
private const val NEW_STATUS = "NEW"
private const val MAX_MESSAGE_LENGTH = 4000
private val MOBILE_PATTERN = Regex("^1[3-9]\\d{9}$")
