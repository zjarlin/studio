package site.addzero.biz.iot.driver.binding

import org.koin.core.annotation.Single
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.iot.driver.DriverConfigValidationRequest
import site.addzero.biz.iot.driver.DriverConfigValidator
import site.addzero.biz.iot.driver.binding.generated.entity.IotDriverBinding
import site.addzero.biz.iot.driver.binding.generated.entity.IotThingBinding
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.biz.iot.collection.PollingBindingValidator
import site.addzero.biz.iot.simulation.SimulationConfigurationParser
import site.addzero.platform.core.ValidationException

@Single
class IotDriverBindingMutationImpl(
    private val bindingValidator: DriverBindingValidator,
    private val pollingValidator: PollingBindingValidator,
    private val simulationParser: SimulationConfigurationParser,
) : CrudMutationSpi<IotDriverBinding> {
    override val entityClass = IotDriverBinding::class

    override fun beforeCreate(entity: IotDriverBinding) = validate(entity)
    override fun beforeUpsert(entity: IotDriverBinding) = validate(entity)
    override fun beforeUpdate(entity: IotDriverBinding) = validate(entity)

    private fun validate(entity: IotDriverBinding) {
        bindingValidator.validate(entity.capabilityKey, entity.capabilityVersion, entity.configuration, binding = false)
        pollingValidator.validate(entity)
        if (entity.status == 1 && entity.configuration["transport"]?.stringValue() == "SIMULATOR") {
            simulationParser.parse(entity.configuration)
        }
    }
}

@Single
class IotThingBindingMutationImpl(
    private val bindingValidator: DriverBindingValidator,
) : CrudMutationSpi<IotThingBinding> {
    override val entityClass = IotThingBinding::class

    override fun beforeCreate(entity: IotThingBinding) = validate(entity)
    override fun beforeUpsert(entity: IotThingBinding) = validate(entity)
    override fun beforeUpdate(entity: IotThingBinding) = validate(entity)

    private fun validate(entity: IotThingBinding) {
        bindingValidator.validate(entity.capabilityKey, entity.capabilityVersion, entity.configuration, binding = true)
    }
}

@Single
class DriverBindingValidator(
    private val catalog: DriverCatalog,
    private val validator: DriverConfigValidator,
) {
    fun validate(
        capabilityKey: String?,
        capabilityVersion: String?,
        configuration: tools.jackson.databind.JsonNode,
        binding: Boolean,
    ) {
        val normalizedKey = capabilityKey?.takeIf(String::isNotBlank)
        if (normalizedKey == null) {
            val request = DriverConfigValidationRequest(config = configuration, binding = binding)
            val result = validator.validate(request)
            if (!result.valid) throw ValidationException(result.errors.joinToString("；"))
            return
        }
        val capability = catalog.requireCapability(normalizedKey)
        require(capability.version == capabilityVersion) {
            "专有编解码能力版本不匹配: $normalizedKey，配置为 $capabilityVersion，当前为 ${capability.version}"
        }
        val result = validator.validate(DriverConfigValidationRequest(normalizedKey, configuration, binding))
        if (!result.valid) throw ValidationException(result.errors.joinToString("；"))
    }
}
