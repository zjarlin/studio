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
        // 必须在 SDK 公共线程池使用系统类加载器之前初始化 ServiceLoader 缓存，
        // 因为系统类加载器看不到可执行 JAR 内部的驱动和编解码器。
        check(EncodingManager.getDefault().getEncoding(EncodingUnsignedBinary.NAME).isPresent) {
            "设备协议编码器未加载"
        }
        ByteOrderManager.getDefault()
        return DefaultPlcDriverManager()
    } finally {
        thread.contextClassLoader = previous
    }
}
