package site.addzero.biz.system.message

import site.addzero.biz.system.message.generated.entity.Notice
import site.addzero.biz.system.message.generated.entity.NotifyTemplate
import site.addzero.biz.system.message.generated.entity.UserMessage
import site.addzero.biz.system.message.generated.service.NoticeService
import site.addzero.biz.system.message.generated.service.NotifyTemplateService
import site.addzero.biz.system.message.generated.service.UserMessageService
import site.addzero.platform.core.PageResult
import site.addzero.platform.lowcode.IService
import kotlin.reflect.KClass

internal class TestNoticeService : TestMessageCrudService<Notice>(
    entityClass = Notice::class,
    modelCode = "notice",
), NoticeService

internal class TestNotifyTemplateService : TestMessageCrudService<NotifyTemplate>(
    entityClass = NotifyTemplate::class,
    modelCode = "notifyTemplate",
), NotifyTemplateService

internal class TestUserMessageService : TestMessageCrudService<UserMessage>(
    entityClass = UserMessage::class,
    modelCode = "userMessage",
), UserMessageService

internal abstract class TestMessageCrudService<E : Any>(
    override val entityClass: KClass<E>,
    modelCode: String,
) : IService<E> {
    override val contract = runtimeModelContract(modelCode)
    var pageNo: Int? = null
    var pageSize: Int? = null

    override suspend fun create(entity: E): E = entity

    override suspend fun upsert(entity: E): E = entity

    override suspend fun update(entity: E): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): E? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = emptyList()

    override suspend fun listByCondition(condition: E?): List<E> = emptyList()
}
