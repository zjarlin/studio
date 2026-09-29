package site.addzero.iot.simulation.nodes

import org.eclipse.milo.opcua.stack.core.util.SelfSignedCertificateBuilder
import org.eclipse.milo.opcua.stack.core.util.SelfSignedCertificateGenerator

/** 匿名模拟端点仍发布应用证书，兼容需要读取证书的标准客户端。 */
internal object NodeIdentity {
    val certificate by lazy {
        val keys = SelfSignedCertificateGenerator.generateRsaKeyPair(2048)
        SelfSignedCertificateBuilder(keys).setCommonName("Device Simulator")
            .setApplicationUri("urn:device-simulator").addDnsName("localhost").addIpAddress("127.0.0.1").build()
    }
}
