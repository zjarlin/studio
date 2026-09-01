@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.biz.system.oauth2.controller

import io.ktor.http.HttpStatusCode
import io.ktor.openapi.JsonSchema
import io.ktor.openapi.JsonType
import io.ktor.openapi.ReferenceOr
import io.ktor.server.application.call
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.routing.openapi.describe
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.system.oauth2.generated.service.OAuth2TokenAdminService
import site.addzero.platform.web.Controller
import io.ktor.server.response.respond

/**
 * OAuth2 管理端令牌控制器。
 */
@Single
class OAuth2TokenController(
    private val service: OAuth2TokenAdminService,
) : Controller {
    override val routeKey: String = "/system/oauth2-token"

    override fun install(route: Route) {
        route.installOAuth2TokenEndpoints(service)
    }
}

/**
 * 安装 OAuth2 管理端令牌接口。
 */
fun Route.installOAuth2TokenEndpoints(service: OAuth2TokenAdminService) {
    route("/system/oauth2-token") {
        get("/page") {
            val pageNo: Int by call.queryParameters
            val pageSize: Int by call.queryParameters
            val response = service.findPage(pageNo, pageSize)
            call.respond(response)
        }.describe {
            summary = "分页查询 OAuth2 访问令牌"
            tag(OAUTH2_TOKEN_TAG)
            parameters {
                query("pageNo") {
                    required = true
                    description = "页码，从 1 开始。"
                    schema = INTEGER_SCHEMA
                }
                query("pageSize") {
                    required = true
                    description = "每页数量，-1 表示不分页。"
                    schema = INTEGER_SCHEMA
                }
            }
            responses {
                HttpStatusCode.OK {
                    description = "成功或业务错误"
                }
            }
        }
        delete("/delete") {
            val accessToken: String by call.queryParameters
            val response = service.revoke(accessToken)
            call.respond(response)
        }.describe {
            summary = "撤销 OAuth2 访问令牌"
            tag(OAUTH2_TOKEN_TAG)
            parameters {
                query("accessToken") {
                    required = true
                    description = "需要撤销的访问令牌。"
                    schema = STRING_SCHEMA
                }
            }
            responses {
                HttpStatusCode.OK {
                    description = "成功或业务错误"
                }
            }
        }
        delete("/delete-list") {
            val accessTokens: List<String> by call.queryParameters
            val response = service.revokeAll(accessTokens)
            call.respond(response)
        }.describe {
            summary = "批量撤销 OAuth2 访问令牌"
            tag(OAUTH2_TOKEN_TAG)
            parameters {
                query("accessTokens") {
                    required = true
                    description = "需要撤销的访问令牌，可重复传递。"
                    schema = STRING_LIST_SCHEMA
                }
            }
            responses {
                HttpStatusCode.OK {
                    description = "成功或业务错误"
                }
            }
        }
    }
}

private const val OAUTH2_TOKEN_TAG = "OAuth2 访问令牌"
private val INTEGER_SCHEMA = JsonSchema(type = JsonType.INTEGER)
private val STRING_SCHEMA = JsonSchema(type = JsonType.STRING)
private val STRING_LIST_SCHEMA = JsonSchema(
    type = JsonType.ARRAY,
    items = ReferenceOr.Value(STRING_SCHEMA),
)
