package site.addzero.starter.web

/** HTTP API 路由前缀配置 SPI。 */
interface ApiRoutingConfigSpi {
    val prefix: ApiRoutePrefix
}