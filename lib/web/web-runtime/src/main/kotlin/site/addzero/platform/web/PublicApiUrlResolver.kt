package site.addzero.platform.web

/** 将领域模型提供的 API 相对路径解析为当前宿主的公开访问地址。 */
fun interface PublicApiUrlResolver {
    fun resolve(resourceUrl: String): String
}
