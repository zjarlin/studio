package site.addzero.dictionary.translation

@Target(AnnotationTarget.PROPERTY, AnnotationTarget.PROPERTY_GETTER)
@Retention(AnnotationRetention.BINARY)
annotation class Dict(
    val code: String,
)
