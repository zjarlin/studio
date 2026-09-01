package site.addzero.iot.driver

data class DriverConfigValidationResult(
    val valid: Boolean,
    val errors: List<String>,
)
