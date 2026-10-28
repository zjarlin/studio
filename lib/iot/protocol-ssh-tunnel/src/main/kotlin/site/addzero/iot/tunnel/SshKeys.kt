package site.addzero.iot.tunnel

import org.apache.sshd.common.NamedResource
import org.apache.sshd.common.config.keys.FilePasswordProvider
import org.apache.sshd.common.config.keys.loader.KeyPairResourceParser
import org.apache.sshd.common.config.keys.loader.openssh.OpenSSHKeyPairResourceParser
import org.apache.sshd.common.config.keys.loader.pem.PEMResourceParserUtils
import java.security.KeyPair

/** 私钥解析：支持 OpenSSH 与 PEM 文本，口令可选；解析不出密钥时明确报错而不是静默空集合。 */
internal object SshKeys {
    private val parser: KeyPairResourceParser = KeyPairResourceParser.aggregate(
        PEMResourceParserUtils.PROXY,
        OpenSSHKeyPairResourceParser.INSTANCE,
    )

    fun load(privateKey: String, passphrase: String?): Collection<KeyPair> {
        val name = NamedResource.ofName("ssh.private-key")
        val passwordProvider = passphrase?.let(FilePasswordProvider::of) ?: FilePasswordProvider.EMPTY
        val pairs = parser.loadKeyPairs(null, name, passwordProvider, privateKey.reader())
        require(pairs.isNotEmpty()) { "SSH 私钥无法解析：请提供 OpenSSH 或 PEM 格式的私钥" }
        return pairs
    }
}
