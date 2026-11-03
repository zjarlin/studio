package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/**
 * 流程表达式的安全求值：只支持变量引用、字面量与四则运算、比较。
 * 不执行任意脚本，也不访问反射、类加载器或文件系统。
 */
object ScadaFlowExpression {

    fun evaluateBoolean(expression: String, values: Map<String, Any?>): Boolean {
        val value = evaluate(expression, values)
        return when (value) {
            null -> false
            is Boolean -> value
            is Number -> value.toDouble() != 0.0
            else -> value.toString().toBooleanStrictOrNull() ?: value.toString().isNotBlank()
        }
    }

    fun evaluate(expression: String, values: Map<String, Any?>): Any? {
        val parser = Parser(expression, values)
        val result = parser.parseExpression()
        parser.requireEnd()
        return result
    }

    private class Parser(private val text: String, private val values: Map<String, Any?>) {
        private var index = 0

        fun parseExpression(): Any? = parseOr()

        private fun parseOr(): Any? {
            var left = parseAnd()
            while (true) {
                skipSpace()
                if (!text.startsWith("||", index)) {
                    return left
                }
                index += 2
                val right = parseAnd()
                left = truthy(left) || truthy(right)
            }
        }

        private fun parseAnd(): Any? {
            var left = parseComparison()
            while (true) {
                skipSpace()
                if (!text.startsWith("&&", index)) {
                    return left
                }
                index += 2
                val right = parseComparison()
                left = truthy(left) && truthy(right)
            }
        }

        private fun truthy(value: Any?): Boolean = when (value) {
            null -> false
            is Boolean -> value
            is Number -> value.toDouble() != 0.0
            else -> value.toString().isNotBlank()
        }

        fun requireEnd() {
            skipSpace()
            if (index < text.length) {
                throw ValidationException("表达式包含不支持的语法：${text.substring(index)}")
            }
        }

        private fun parseComparison(): Any? {
            val left = parseAdditive()
            skipSpace()
            val operator = peekOperator(listOf(">=", "<=", "==", "!=", ">", "<"))
            if (operator == null) {
                return left
            }
            index += operator.length
            val right = parseAdditive()
            return compare(left, operator, right)
        }

        private fun parseAdditive(): Any? {
            var left = parseMultiplicative()
            while (true) {
                skipSpace()
                if (index >= text.length || (text[index] != '+' && text[index] != '-')) {
                    return left
                }
                val operator = text[index]
                index += 1
                val right = parseMultiplicative()
                left = arithmetic(left, right, operator)
            }
        }

        private fun parseMultiplicative(): Any? {
            var left = parseUnary()
            while (true) {
                skipSpace()
                if (index >= text.length || (text[index] != '*' && text[index] != '/' && text[index] != '%')) {
                    return left
                }
                val operator = text[index]
                index += 1
                val right = parseUnary()
                left = arithmetic(left, right, operator)
            }
        }

        private fun parseUnary(): Any? {
            skipSpace()
            if (index < text.length && text[index] == '-') {
                index += 1
                val value = parseUnary()
                val number = toNumber(value) ?: throw ValidationException("负号只能作用于数值")
                return -number
            }
            return parsePrimary()
        }

        private fun parsePrimary(): Any? {
            skipSpace()
            if (index >= text.length) {
                throw ValidationException("表达式意外结束")
            }
            val current = text[index]
            if (current == '(') {
                index += 1
                val value = parseExpression()
                skipSpace()
                if (index >= text.length || text[index] != ')') {
                    throw ValidationException("表达式括号不匹配")
                }
                index += 1
                return value
            }
            if (current == '\'' || current == '"') {
                return parseString(current)
            }
            if (current.isDigit() || current == '.') {
                return parseNumber()
            }
            if (current.isLetter() || current == '_') {
                return parseIdentifier()
            }
            throw ValidationException("表达式包含无法识别的字符：$current")
        }

        private fun parseString(quote: Char): String {
            index += 1
            val builder = StringBuilder()
            while (index < text.length && text[index] != quote) {
                val character = text[index]
                if (character == '\\' && index + 1 < text.length) {
                    index += 1
                    builder.append(text[index])
                } else {
                    builder.append(character)
                }
                index += 1
            }
            if (index >= text.length) {
                throw ValidationException("表达式字符串缺少结束引号")
            }
            index += 1
            return builder.toString()
        }

        private fun parseNumber(): Double {
            val start = index
            var seenDot = false
            while (index < text.length) {
                val character = text[index]
                if (character.isDigit()) {
                    index += 1
                    continue
                }
                if (character == '.' && !seenDot) {
                    seenDot = true
                    index += 1
                    continue
                }
                break
            }
            return text.substring(start, index).toDoubleOrNull()
                ?: throw ValidationException("无效数值：${text.substring(start, index)}")
        }

        private fun parseIdentifier(): Any? {
            val start = index
            while (index < text.length && (text[index].isLetterOrDigit() || text[index] == '_' || text[index] == '.')) {
                index += 1
            }
            val token = text.substring(start, index)
            return when (token) {
                "true" -> true
                "false" -> false
                "null" -> null
                else -> values[token] ?: throw ValidationException("表达式引用了未知变量：$token")
            }
        }

        private fun peekOperator(operators: List<String>): String? {
            for (operator in operators) {
                if (text.startsWith(operator, index)) {
                    return operator
                }
            }
            return null
        }

        private fun skipSpace() {
            while (index < text.length && text[index].isWhitespace()) {
                index += 1
            }
        }

        private fun compare(left: Any?, operator: String, right: Any?): Boolean {
            val leftNumber = toNumber(left)
            val rightNumber = toNumber(right)
            if (leftNumber != null && rightNumber != null) {
                return when (operator) {
                    ">" -> leftNumber > rightNumber
                    "<" -> leftNumber < rightNumber
                    ">=" -> leftNumber >= rightNumber
                    "<=" -> leftNumber <= rightNumber
                    "==" -> leftNumber == rightNumber
                    "!=" -> leftNumber != rightNumber
                    else -> throw ValidationException("不支持的操作符：$operator")
                }
            }
            val leftText = left?.toString()
            val rightText = right?.toString()
            return when (operator) {
                "==" -> leftText == rightText
                "!=" -> leftText != rightText
                ">" -> (leftText ?: "") > (rightText ?: "")
                "<" -> (leftText ?: "") < (rightText ?: "")
                ">=" -> (leftText ?: "") >= (rightText ?: "")
                "<=" -> (leftText ?: "") <= (rightText ?: "")
                else -> throw ValidationException("不支持的操作符：$operator")
            }
        }

        private fun arithmetic(left: Any?, right: Any?, operator: Char): Any {
            val leftNumber = toNumber(left) ?: throw ValidationException("运算需要数值")
            val rightNumber = toNumber(right) ?: throw ValidationException("运算需要数值")
            return when (operator) {
                '+' -> leftNumber + rightNumber
                '-' -> leftNumber - rightNumber
                '*' -> leftNumber * rightNumber
                '/' -> if (rightNumber == 0.0) throw ValidationException("除数不能为零") else leftNumber / rightNumber
                '%' -> if (rightNumber == 0.0) throw ValidationException("取模的除数不能为零") else leftNumber % rightNumber
                else -> throw ValidationException("不支持的运算符：$operator")
            }
        }

        private fun toNumber(value: Any?): Double? = when (value) {
            null -> null
            is Number -> value.toDouble()
            is String -> value.toDoubleOrNull()
            else -> null
        }
    }
}
