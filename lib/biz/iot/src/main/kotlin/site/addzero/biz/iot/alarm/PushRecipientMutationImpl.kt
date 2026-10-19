package site.addzero.biz.iot.alarm

import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.generated.entity.IotPushRecipient
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded

/**
 * 告警接收人写操作校验：手机号或邮箱至少填写一项。
 * 数据库已放宽 NOT NULL，由应用层保证"至少一项非空"的业务约束。
 */
@Single
class PushRecipientMutationImpl : CrudMutationSpi<IotPushRecipient> {
    override val entityClass = IotPushRecipient::class

    override fun prepareCreate(entity: IotPushRecipient): IotPushRecipient {
        validateContact(entity)
        return entity
    }

    override fun prepareUpdate(entity: IotPushRecipient): IotPushRecipient {
        validateContact(entity)
        return entity
    }

    override fun prepareUpsert(entity: IotPushRecipient): IotPushRecipient {
        validateContact(entity)
        return entity
    }

    private fun validateContact(entity: IotPushRecipient) {
        val hasMobile = !entity.loaded("mobile") { mobile }.isNullOrBlank()
        val hasEmail = !entity.loaded("email") { email }.isNullOrBlank()
        require(hasMobile || hasEmail) { "手机号和邮箱至少填写一项" }
    }
}
