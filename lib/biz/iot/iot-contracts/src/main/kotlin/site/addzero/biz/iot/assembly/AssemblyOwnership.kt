package site.addzero.biz.iot.assembly

import org.babyfish.jimmer.ImmutableObjects
import site.addzero.platform.core.ValidationException

/** 目录只编辑资产资料，产品归属必须经过装配事务。 */
fun requireAssemblyOwnership(entity: Any, association: String) {
    if (ImmutableObjects.isLoaded(entity, association)) {
        throw ValidationException("产品归属请在设备的模型与装配页修改")
    }
}
