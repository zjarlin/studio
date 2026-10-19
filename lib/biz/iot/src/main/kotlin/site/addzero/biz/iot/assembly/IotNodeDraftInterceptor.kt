package site.addzero.biz.iot.assembly

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.DraftInterceptor
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.IotDeviceCategory
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.product.generated.entity.IotProductCategory
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeDraft

/** 新资产的图类型属于业务不变量，不依赖特定数据库的列默认值。 */
@Single
class IotNodeDraftInterceptor : DraftInterceptor<BaseNode, BaseNodeDraft> {
    override fun beforeSave(draft: BaseNodeDraft, original: BaseNode?) {
        if (original != null) return
        val type = when (draft) {
            is IotDevice -> "DEVICE"
            is IotProduct -> "PRODUCT"
            is IotDeviceCategory -> "DEVICE_CATEGORY"
            is IotProductCategory -> "PRODUCT_CATEGORY"
            else -> return
        }
        if (!ImmutableObjects.isLoaded(draft, "nodeType")) {
            draft.nodeType = type
        }
        if ((draft is IotDeviceCategory || draft is IotProductCategory) && !ImmutableObjects.isLoaded(draft, "namespace")) {
            draft.namespace = "iot"
        }
    }
}
