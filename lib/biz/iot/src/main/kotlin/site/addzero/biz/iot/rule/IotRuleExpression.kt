package site.addzero.biz.iot.rule
import site.addzero.iot.driver.*

import com.fasterxml.jackson.annotation.JsonSubTypes
import com.fasterxml.jackson.annotation.JsonTypeInfo
import site.addzero.biz.iot.rule.generated.dto.IotRuleCondition
import site.addzero.biz.iot.rule.generated.dto.IotRuleGroup

/** 规则字段操作符。 */
enum class IotRuleOperator(
    val code: String,
    val description: String,
) {
    EQ("EQ", "等于"),
    NE("NE", "不等于"),
    GT("GT", "大于"),
    GE("GE", "大于等于"),
    LT("LT", "小于"),
    LE("LE", "小于等于"),
    BETWEEN("BETWEEN", "区间内"),
    NOT_BETWEEN("NOT_BETWEEN", "不在区间内"),
    IN("IN", "属于集合"),
    NOT_IN("NOT_IN", "不属于集合"),
    CONTAINS("CONTAINS", "包含"),
    NOT_CONTAINS("NOT_CONTAINS", "不包含"),
    STARTS_WITH("STARTS_WITH", "开头为"),
    ENDS_WITH("ENDS_WITH", "结尾为"),
    MATCHES("MATCHES", "匹配正则"),
    IS_NULL("IS_NULL", "为空"),
    IS_NOT_NULL("IS_NOT_NULL", "非空"),
    CHANGED("CHANGED", "发生变化"),
    CHANGED_TO("CHANGED_TO", "变化为"),
    CHANGED_FROM("CHANGED_FROM", "从某值变化"),
}

/** 规则组合与约束操作符。 */
enum class IotRuleGroupOperator(
    val code: String,
    val description: String,
) {
    AND("AND", "且或同时满足"),
    OR("OR", "或任一满足"),
    NOT("NOT", "非或取反"),
    AT_MOST_ONE("AT_MOST_ONE", "不可同时开启或最多一个"),
    AT_LEAST_ONE("AT_LEAST_ONE", "至少一个"),
    EXACTLY_ONE("EXACTLY_ONE", "恰好一个"),
    AT_MOST_N("AT_MOST_N", "最多 N 个"),
    AT_LEAST_N("AT_LEAST_N", "至少 N 个"),
    EXACTLY_N("EXACTLY_N", "恰好 N 个"),
    BETWEEN_N_M("BETWEEN_N_M", "N 到 M 个"),
    NONE_OF("NONE_OF", "全部不满足"),
    NOT_ALL("NOT_ALL", "不能全部满足"),
    ALL_OR_NONE("ALL_OR_NONE", "要么全满足要么全不满足"),
}

/** IoT 规则表达式。 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, include = JsonTypeInfo.As.PROPERTY, property = "type")
@JsonSubTypes(
    JsonSubTypes.Type(value = IotRuleCondition::class, name = "condition"),
    JsonSubTypes.Type(value = IotRuleGroup::class, name = "group"),
)
interface IotRuleExpression
