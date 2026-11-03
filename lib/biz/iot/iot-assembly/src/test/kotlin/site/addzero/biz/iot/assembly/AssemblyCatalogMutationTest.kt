package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertThrows
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.platform.core.ValidationException

class AssemblyCatalogMutationTest {
    @Test
    fun `目录资料编辑不要求加载产品关系`() {
        requireAssemblyOwnership(IotDevice { id = 1; name = "设备" }, "product")
        ProductCatalogMutation().beforeUpdate(IotProduct { id = 2; name = "产品" })
    }

    @Test
    fun `归属和反向设备集合必须经装配接口写入`() {
        assertThrows(ValidationException::class.java) {
            requireAssemblyOwnership(IotDevice { id = 1; product = IotProduct { id = 2 } }, "product")
        }
        assertThrows(ValidationException::class.java) {
            ProductCatalogMutation().beforeUpdate(IotProduct { id = 2; devices = emptyList() })
        }
    }
}
