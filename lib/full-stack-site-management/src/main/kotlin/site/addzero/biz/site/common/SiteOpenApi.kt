@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.biz.site.common

import io.ktor.http.ContentType
import io.ktor.openapi.jsonSchema
import io.ktor.server.routing.Route
import io.ktor.server.routing.openapi.describe

/** Adds OpenAPI metadata to operations that cannot be derived from entity CRUD metadata. */
internal fun Route.siteOperation(summary: String, tag: String): Route = describe {
    this.summary = summary
    tag(tag)
}

/** Adds a required JSON body to a handwritten site operation. */
internal inline fun <reified T : Any> Route.siteJsonBodyOperation(
    summary: String,
    tag: String,
    bodyDescription: String,
): Route = describe {
    this.summary = summary
    tag(tag)
    requestBody {
        required = true
        description = bodyDescription
        ContentType.Application.Json {
            schema = jsonSchema<T>()
        }
    }
}
