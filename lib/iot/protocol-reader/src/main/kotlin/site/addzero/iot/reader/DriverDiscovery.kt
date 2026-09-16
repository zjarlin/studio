package site.addzero.iot.reader

import org.apache.plc4x.java.DefaultPlcDriverManager
import org.apache.plc4x.java.spi.buffers.bytebased.byteorder.ByteOrderManager
import org.apache.plc4x.java.spi.buffers.bytebased.encoding.EncodingManager
import org.apache.plc4x.java.spi.buffers.bytebased.encoding.EncodingUnsignedBinary

internal fun discoverDrivers(): DefaultPlcDriverManager {
    val thread = Thread.currentThread()
    val previous = thread.contextClassLoader
    try {
        thread.contextClassLoader = IndustrialDeviceReader::class.java.classLoader
        // Initialize ServiceLoader caches before SDK common-pool threads use the system
        // loader, which cannot see drivers/codecs inside an executable JAR.
        check(EncodingManager.getDefault().getEncoding(EncodingUnsignedBinary.NAME).isPresent) {
            "设备协议编码器未加载"
        }
        ByteOrderManager.getDefault()
        return DefaultPlcDriverManager()
    } finally {
        thread.contextClassLoader = previous
    }
}
