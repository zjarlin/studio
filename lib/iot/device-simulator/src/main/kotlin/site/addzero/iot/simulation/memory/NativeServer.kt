package site.addzero.iot.simulation.memory

import com.sun.jna.*
import com.sun.jna.ptr.PointerByReference
import com.sun.jna.ptr.ShortByReference

/** Snap7 官方 C ABI；只声明服务端使用的函数，不实现 S7 协议。 */
internal interface NativeServer : Library {
    fun Srv_Create(): Pointer
    fun Srv_Destroy(server: PointerByReference)
    fun Srv_SetParam(server: Pointer, parameter: Int, value: ShortByReference): Int
    fun Srv_RegisterArea(server: Pointer, area: Int, block: Int, data: Pointer, size: Int): Int
    fun Srv_SetRWAreaCallback(server: Pointer, callback: AccessCallback, user: Pointer?): Int
    fun Srv_StartTo(server: Pointer, host: String): Int
    fun Srv_Stop(server: Pointer): Int

    interface AccessCallback : Callback {
        fun invoke(user: Pointer?, sender: Int, operation: Int, tag: Pointer, data: Pointer): Int
    }

    companion object {
        val instance: NativeServer by lazy {
            val platform = if (Platform.isMac()) "darwin-universal" else Platform.RESOURCE_PREFIX
            val name = if (Platform.isWindows()) "snap7.dll" else if (Platform.isMac()) "libsnap7.dylib" else "libsnap7.so"
            val resource = "/native/$platform/$name"
            require(NativeServer::class.java.getResource(resource) != null) { "未打包当前平台的 Snap7 本机库：$platform" }
            val file = Native.extractFromResourcePath(resource, NativeServer::class.java.classLoader)
            Native.load(file.absolutePath, NativeServer::class.java)
        }
    }
}
