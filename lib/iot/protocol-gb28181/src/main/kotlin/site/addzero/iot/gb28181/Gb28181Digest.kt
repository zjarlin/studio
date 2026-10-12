package site.addzero.iot.gb28181

import java.security.MessageDigest
import java.util.Locale

/**
 * SIP Digest 鉴权（RFC 2617）。GB28181 的 REGISTER 挑战/应答用 MD5，
 * HA1 = MD5(user:realm:password)，HA2 = MD5(METHOD:uri)，response = MD5(HA1:nonce:HA2)。
 */
internal object Gb28181Digest {
    fun md5Hex(text: String): String {
        val digest = MessageDigest.getInstance("MD5").digest(text.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    /** 生成挑战头；nonce 每次注册都应变化，避免重放。 */
    fun challenge(realm: String, nonce: String): String =
        "Digest realm=\"$realm\", nonce=\"$nonce\", algorithm=MD5, qop=\"auth\""

    /**
     * 校验设备 REGISTER 的 Authorization 头。
     * 只做与自身口令的一致性比对：不缓存 nonce，也不据此授予任何权限。
     */
    fun verify(header: String, method: String, realm: String, password: String): Boolean {
        val fields = parse(header)
        val username = fields["username"] ?: return false
        val nonce = fields["nonce"] ?: return false
        val uri = fields["uri"] ?: return false
        val response = fields["response"] ?: return false
        val expected = expected(username, realm, password, method, uri, nonce)
        // 固定长度再比较，避免按长度提前返回。
        return constantTimeEquals(expected, response.lowercase(Locale.ROOT))
    }

    fun expected(username: String, realm: String, password: String, method: String, uri: String, nonce: String): String {
        val ha1 = md5Hex("$username:$realm:$password")
        val ha2 = md5Hex("$method:$uri")
        return md5Hex("$ha1:$nonce:$ha2")
    }

    /** 解析 `Digest a="b", c="d"` 形式的头。 */
    fun parse(header: String): Map<String, String> {
        val text = header.substringAfter("Digest", header).trim()
        val result = LinkedHashMap<String, String>()
        Regex("([A-Za-z0-9_]+)\\s*=\\s*\"([^\"]*)\"").findAll(text).forEach { match ->
            result[match.groupValues[1].lowercase(Locale.ROOT)] = match.groupValues[2]
        }
        return result
    }

    private fun constantTimeEquals(left: String, right: String): Boolean {
        if (left.length != right.length) {
            return false
        }
        var diff = 0
        for (index in left.indices) {
            diff = diff or (left[index].code xor right[index].code)
        }
        return diff == 0
    }
}
