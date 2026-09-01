package site.addzero.biz.system.mail

import site.addzero.biz.system.mail.generated.entity.MailTemplate

fun MailTemplate.renderTitle(params: Map<String, String>): String = title.renderMailTemplate(params)

fun MailTemplate.renderContent(params: Map<String, String>): String = content.renderMailTemplate(params)

private fun String.renderMailTemplate(params: Map<String, String>): String =
    params.entries.fold(this) { rendered, (name, value) ->
        rendered.replace("\${$name}", value).replace("{$name}", value)
    }
