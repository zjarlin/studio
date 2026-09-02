package site.addzero.biz.system.user

import java.net.URI

internal fun String.isValidAvatarUrlReference(): Boolean {
    val uri = runCatching { URI(this) }.getOrNull() ?: return false
    if (uri.isAbsolute) {
        return uri.scheme.lowercase() in URL_SCHEMES && !uri.host.isNullOrBlank()
    }
    return uri.rawAuthority == null && uri.rawPath?.startsWith('/') == true
}

private val URL_SCHEMES = setOf("http", "https")
