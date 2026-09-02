package site.addzero.biz.system.oauth2.util

import io.ktor.http.encodeURLParameter
import site.addzero.biz.system.oauth2.generated.dto.OAuth2TokenSnapshot

/**
 * 构建授权码模式回调地址。
 */
internal fun buildAuthorizationCodeRedirect(
    redirectUri: String,
    code: String,
    state: String?,
): String = appendQueryParameters(
    redirectUri,
    buildList {
        add("code" to code)
        state?.let { value -> add("state" to value) }
    },
)

/**
 * 构建简化模式回调地址。
 */
internal fun buildImplicitRedirect(
    redirectUri: String,
    token: OAuth2TokenSnapshot,
    expiresIn: Long,
    state: String?,
    additionalInformation: Map<String, Any?>,
): String = appendFragmentParameters(
    redirectUri,
    buildList {
        add("access_token" to token.accessToken)
        add("token_type" to "bearer")
        add("expires_in" to expiresIn.toString())
        state?.let { value -> add("state" to value) }
        token.scopes.joinToString(" ").takeIf(String::isNotBlank)?.let { value -> add("scope" to value) }
        additionalInformation.forEach { (key, value) ->
            value?.let { extra -> add(key to extra.toString()) }
        }
    },
)

/**
 * 构建用户拒绝授权的回调地址。
 */
internal fun buildDeniedRedirect(
    redirectUri: String,
    responseType: String,
    state: String?,
): String {
    val parameters = buildList {
        add("error" to "access_denied")
        add("error_description" to "User denied access")
        state?.let { value -> add("state" to value) }
    }
    return if (responseType.contains("code")) {
        appendQueryParameters(redirectUri, parameters)
    } else {
        appendFragmentParameters(redirectUri, parameters)
    }
}

private fun appendQueryParameters(base: String, parameters: List<Pair<String, String>>): String {
    if (parameters.isEmpty()) {
        return base
    }
    val fragmentIndex = base.indexOf('#')
    val withoutFragment = if (fragmentIndex < 0) base else base.substring(0, fragmentIndex)
    val fragment = if (fragmentIndex < 0) "" else base.substring(fragmentIndex)
    val separator = when {
        '?' !in withoutFragment -> "?"
        withoutFragment.endsWith('?') || withoutFragment.endsWith('&') -> ""
        else -> "&"
    }
    return withoutFragment + separator + parameters.encoded() + fragment
}

private fun appendFragmentParameters(base: String, parameters: List<Pair<String, String>>): String {
    if (parameters.isEmpty()) {
        return base
    }
    val fragmentIndex = base.indexOf('#')
    val withoutFragment = if (fragmentIndex < 0) base else base.substring(0, fragmentIndex)
    val existingFragment = if (fragmentIndex < 0) "" else base.substring(fragmentIndex + 1)
    val fragment = buildList {
        existingFragment.takeIf(String::isNotEmpty)?.let(::add)
        add(parameters.encoded())
    }.joinToString("&")
    return "$withoutFragment#$fragment"
}

private fun List<Pair<String, String>>.encoded(): String =
    joinToString("&") { (key, value) -> "${key.encodeURLParameter()}=${value.encodeURLParameter()}" }
