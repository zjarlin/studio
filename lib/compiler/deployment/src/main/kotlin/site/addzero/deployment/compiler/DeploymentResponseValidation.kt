package site.addzero.deployment.compiler

/** HTTP 成功仍须验证业务结果；Node 也由流水线的前端构建使用。 */
internal fun responseValidationScript(health: Boolean): String {
    val ktsDollar = "\${'$'}"
    val condition = if (health) "data.status === \"UP\"" else
        "data.applicationId === process.argv[1] && data.revision === process.argv[2] && data.upstreamBaseUrl === process.argv[3]"
    val arguments = if (health) "" else " \"\${'$'}gateway_application\" \"\${'$'}revision\" \"\${'$'}upstream\""
    return """
        printf '%s\n' "${ktsDollar}response"
        printf '%s' "${ktsDollar}response" | node -e '
            const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
            const data = result && Object.hasOwn(result, "code") ? result.data : result;
            if (!result || (Object.hasOwn(result, "code") && result.code !== 0) || !data || !($condition)) {
                console.error("Deployment response validation failed");
                process.exit(1);
            }
        '$arguments
    """.trimIndent().replace("\n", "\n                        ")
}
