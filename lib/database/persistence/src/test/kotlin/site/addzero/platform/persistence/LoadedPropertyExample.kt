package site.addzero.platform.persistence

import org.babyfish.jimmer.Immutable

@Immutable
interface LoadedPropertyExample {
    val value: String?
}
