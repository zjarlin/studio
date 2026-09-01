package site.addzero.platform.persistence

import org.babyfish.jimmer.ImmutableObjects

/** 仅在不可变对象属性已加载时读取属性值。 */
inline fun <E : Any, T> E.loaded(propertyName: String, getter: E.() -> T): T? {
    if (!ImmutableObjects.isLoaded(this, propertyName)) {
        return null
    }
    return getter()
}
