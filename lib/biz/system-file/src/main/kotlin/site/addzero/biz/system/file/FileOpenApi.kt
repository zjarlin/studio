@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.biz.system.file

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.openapi.GenericElement
import io.ktor.openapi.JsonSchema
import io.ktor.openapi.JsonType
import io.ktor.openapi.Response
import io.ktor.server.routing.Route
import io.ktor.server.routing.openapi.describe

/** 描述支持范围下载与条件请求的文件内容接口。 */
internal fun Route.describeFileContent(): Route = describe {
    responses {
        HttpStatusCode.OK {
            fileResponseHeaders(includeContentRange = false)
        }
        HttpStatusCode.PartialContent {
            description = "指定字节区间。前端按 Content-Range 校验区间后追加到本地临时文件。"
            fileResponseHeaders(includeContentRange = true)
            ContentType.Application.OctetStream {
                schema = BINARY_SCHEMA
            }
        }
        HttpStatusCode.NotModified {
            description = "ETag 或 Last-Modified 校验命中，文件未变化，不返回正文。"
            validatorResponseHeaders()
        }
        HttpStatusCode.RequestedRangeNotSatisfiable {
            description = "Range 超出文件范围。读取 Content-Range: bytes */{文件总字节数} 后重新确认本地进度。"
            headers {
                fileContentSecurityHeaders()
                header(HttpHeaders.ContentRange) {
                    description = "当前文件总长度，例如 bytes */8388608。"
                    schema = STRING_SCHEMA
                    example = GenericElement("bytes */8388608")
                }
            }
        }
    }
}

/** 声明完整或范围文件响应的公共响应头。 */
private fun Response.Builder.fileResponseHeaders(includeContentRange: Boolean) {
    headers {
        header(HttpHeaders.AcceptRanges) {
            description = "服务端支持的范围单位，固定为 bytes。"
            schema = STRING_SCHEMA
            example = GenericElement("bytes")
        }
        if (includeContentRange) {
            header(HttpHeaders.ContentRange) {
                description = "本次返回的字节区间及文件总长度，例如 bytes 1048576-8388607/8388608。"
                schema = STRING_SCHEMA
                example = GenericElement("bytes 1048576-8388607/8388608")
            }
        }
        header(HttpHeaders.ContentLength) {
            description = "本次响应正文的字节数；206 时不是文件总长度。"
            schema = LONG_SCHEMA
            example = GenericElement(7340032L)
        }
        fileContentSecurityHeaders()
        validatorHeaders()
    }
}

/** 声明 304 响应携带的版本校验头。 */
private fun Response.Builder.validatorResponseHeaders() {
    headers {
        fileContentSecurityHeaders()
        validatorHeaders()
    }
}

/** 声明所有文件内容响应共用的安全响应头。 */
private fun io.ktor.openapi.Headers.Builder.fileContentSecurityHeaders() {
    header(HttpHeaders.ContentDisposition) {
        description = "已知安全的位图、音频和视频使用 inline；HTML、SVG、XML、JavaScript 及未知类型使用 attachment。"
        schema = STRING_SCHEMA
        example = GenericElement("attachment; filename=example.html")
    }
    header(X_CONTENT_TYPE_OPTIONS_HEADER) {
        description = "禁止浏览器猜测 MIME 类型，固定为 nosniff。"
        schema = STRING_SCHEMA
        example = GenericElement(NO_SNIFF_HEADER_VALUE)
    }
}

/** 声明文件版本校验响应头。 */
private fun io.ktor.openapi.Headers.Builder.validatorHeaders() {
    header(HttpHeaders.ETag) {
        description = "文件版本标识。续传时原样传入 If-Range，缓存校验时原样传入 If-None-Match。"
        schema = STRING_SCHEMA
        example = GenericElement("\"file-42-8388608-1786550400000\"")
    }
    header(HttpHeaders.LastModified) {
        description = "文件最后修改时间，可用于 If-Modified-Since 或 If-Range。"
        schema = STRING_SCHEMA
        example = GenericElement("Wed, 12 Aug 2026 12:00:00 GMT")
    }
}

private val STRING_SCHEMA = JsonSchema(type = JsonType.STRING)
private val LONG_SCHEMA = JsonSchema(type = JsonType.INTEGER, format = "int64")
private val BINARY_SCHEMA = JsonSchema(type = JsonType.STRING, format = "binary")
