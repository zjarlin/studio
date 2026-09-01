package site.addzero.jimmer.lowquery.annotation

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Eq(
    val name: String = "",
    val nullable: Boolean = true,
    val targetField: String = "",
)

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Ne(val name: String = "", val nullable: Boolean = true, val targetField: String = "")

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Gt(val name: String = "", val nullable: Boolean = true, val targetField: String = "")

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Ge(val name: String = "", val nullable: Boolean = true, val targetField: String = "")

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Lt(val name: String = "", val nullable: Boolean = true, val targetField: String = "")

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Le(val name: String = "", val nullable: Boolean = true, val targetField: String = "")

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Like(
    val name: String = "",
    val nullable: Boolean = true,
    val targetField: String = "",
)

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Keyword(
    val name: String = "keyword",
    val nullable: Boolean = true,
)

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class In(
    val name: String = "",
    val nullable: Boolean = true,
    val targetField: String = "",
)

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class Between(
    val startName: String = "",
    val endName: String = "",
    val targetField: String = "",
)

@Target(AnnotationTarget.PROPERTY, AnnotationTarget.CLASS)
@Retention(AnnotationRetention.BINARY)
annotation class TimeRange(
    val name: String = "",
)

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class LowQueryIgnore

enum class JimmerLowQueryOperator {
    EQ,
    NE,
    GT,
    GE,
    LT,
    LE,
    IS_NULL,
    IS_NOT_NULL,
}

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.BINARY)
annotation class StateSwitch(
    val name: String = "",
    val targetField: String = "",
    val trueValue: String = "true",
    val trueOperator: JimmerLowQueryOperator = JimmerLowQueryOperator.EQ,
    val trueExpression: String,
    val falseValue: String = "false",
    val falseOperator: JimmerLowQueryOperator = JimmerLowQueryOperator.EQ,
    val falseExpression: String,
    val nullable: Boolean = true,
)
