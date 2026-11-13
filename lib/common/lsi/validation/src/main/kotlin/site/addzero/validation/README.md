# Validation Catalog

Declares validation LSI plus the runtime rule metadata SPI.

Kotlin validation source rendering, the `ServiceLoader` catalog aggregator and
duplicate/parameter validation were retired with the generator chain: only
`StandardLowcodeValidationRuleExecutor` consumes these declarations at runtime.
