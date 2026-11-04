package site.addzero.deployment.compiler

/** 前端制品和反向代理由宿主注入，配置不记录部署机器信息。 */
internal fun renderDeploymentWebCompose(): String {
    val dollar = '$'
    return """
          web:
            image: nginx:1.28-alpine
            restart: unless-stopped
            network_mode: host
            environment:
              WEB_PORT: "${dollar}{WEB_PORT:-8080}"
              PORT: "${dollar}{PORT:-48080}"
              NGINX_ENVSUBST_FILTER: "^(WEB_PORT|PORT)${dollar}${dollar}"
            volumes:
              - type: bind
                source: "${dollar}{APPLICATION_FRONTEND_ARTIFACT:?APPLICATION_FRONTEND_ARTIFACT must be an absolute static directory}"
                target: /srv/web
                read_only: true
              - type: bind
                source: ./nginx.conf
                target: /etc/nginx/templates/default.conf.template
                read_only: true
    """.trimIndent().prependIndent("  ") + "\n"
}

/** 保留 SPA 深链接，API 路径使用应用元数据生成的前缀。 */
internal fun renderDeploymentNginx(apiPrefix: String): String {
    val dollar = '$'
    return """
        server {
            listen 127.0.0.1:${dollar}{WEB_PORT};
            server_name _;
            root /srv/web;
            index index.html;

            location = /actuator/health {
                proxy_pass http://127.0.0.1:${dollar}{PORT}/actuator/health;
            }

            location ${if (apiPrefix == "/") "/backend/" else apiPrefix.trimEnd('/') + "/"} {
                proxy_pass http://127.0.0.1:${dollar}{PORT}${if (apiPrefix == "/") "/" else ""};
                proxy_set_header Host ${dollar}host;
                proxy_set_header X-Forwarded-For ${dollar}proxy_add_x_forwarded_for;
                proxy_set_header X-Forwarded-Proto ${dollar}scheme;
            }

            location / {
                try_files ${dollar}uri ${dollar}uri/ /index.html;
            }
        }
    """.trimIndent() + "\n"
}
