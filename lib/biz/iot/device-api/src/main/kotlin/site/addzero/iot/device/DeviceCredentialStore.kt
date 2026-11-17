package site.addzero.iot.device

/**
 * 设备凭证（客户端证书库、服务端信任证书）的字节读取契约。
 *
 * 协议层只认连接串里的 key，不关心凭证放在本地文件、PostgreSQL BYTEA 还是 MinIO：
 * 具体后端由宿主注入。返回 null 表示「本实现没有这个 key」，调用方可以回退到旧的
 * 本地文件读取，保证升级前已入库的连接配置不用迁移。
 */
interface DeviceCredentialStore {
    fun load(key: String): ByteArray?
}

/**
 * 进程级注册表。
 *
 * 协议驱动由 `object` 单例按 driverId 分发，CLI 与纯 JVM 单测不启动 Koin，没有构造注入点；
 * 因此不能把存储实例挂到 `DeviceClient` 的构造函数上。宿主启动时注册一次，未注册时
 * 协议层自动走本地文件兼容路径。
 */
object DeviceCredentialStores {
    @Volatile
    private var current: DeviceCredentialStore? = null

    fun install(store: DeviceCredentialStore) {
        current = store
    }

    fun current(): DeviceCredentialStore? = current
}
