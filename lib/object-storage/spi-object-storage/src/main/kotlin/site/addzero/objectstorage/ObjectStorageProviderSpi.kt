package site.addzero.objectstorage

/** 由独立模块提供的对象存储实现契约。 */
interface ObjectStorageProviderSpi {
    /** 与宿主配置匹配的稳定实现标识。 */
    val id: String

    /** 创建当前实现的对象存储。 */
    fun create(): ObjectStorage
}
