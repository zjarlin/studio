package site.addzero.biz.iot.device
import site.addzero.iot.driver.*


import site.addzero.biz.iot.device.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test

class IotDeviceCrudMutationHookTest {
    @Test
    fun `validates all generated device save operations`() {
        val validator = RecordingDeviceMutationValidator()
        val hook = IotDeviceCrudMutationImpl(validator)
        val device = IotDevice { name = "PLC" }
        hook.beforeCreate(device)
        hook.beforeUpsert(device)
        hook.beforeUpdate(device)

        assertEquals(3, validator.invocations)
        assertSame(device, validator.device)
    }
}
private class RecordingDeviceMutationValidator : IotDeviceMutationValidator {
    var invocations: Int = 0
    lateinit var device: IotDevice

    override fun validateNameUniqueInCategories(device: IotDevice) {
        invocations += 1
        this.device = device
    }
}
