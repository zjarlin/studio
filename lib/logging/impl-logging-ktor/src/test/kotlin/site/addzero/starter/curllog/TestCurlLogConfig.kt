package site.addzero.starter.curllog

internal data class TestCurlLogConfig(
    override val enabled: Boolean = true,
    override val includeAuthorization: Boolean = false,
    override val maxBodyBytes: Int = 1024 * 1024,
    override val ignoredErrorCodes: Set<Int> = emptySet(),
    override val ignoredExceptionClassNames: Set<String> = emptySet(),
    override val weCom: WeComCurlLogSettings = WeComCurlLogSettings(
        enabled = false,
        webhook = "",
        title = "接口异常",
        maxContentBytes = 3800,
        duplicateIntervalSeconds = 60,
    ),
) : CurlLogConfigSpi
