# {{APPLICATION_ID}} 部署参数（唯一默认值来源，bootstrap 安装为 0600）。
# 运行目录：{{DEPLOY_DIR}}/
# 连接统一 postgres 用容器短名（应用容器在 middleware 网络内），不要写宿主 IP。

COMPOSE_PROJECT_NAME={{APPLICATION_ID}}
APP_ID={{APPLICATION_ID}}

# --- 运行态 ---
# compose：套件按 RUNTIME_RESTART_COMMAND 钩子（或运行目录已有的编排）启动 docker compose
# systemd：应用由宿主单元托管，本套件只切发行链接并 systemctl restart $APP_SERVICE
APP_RUNTIME={{APP_RUNTIME}}
# APP_SERVICE=app-name
# NGINX_MODE：managed = 渲染套件站点模板；external = 站点由应用自己维护
NGINX_MODE=managed

# --- 容器名（compose 运行态） ---
APP_CONTAINER_NAME={{APPLICATION_ID}}
WEB_CONTAINER_NAME={{APPLICATION_ID}}-web

# --- 镜像 ---
# 套件不自带运行编排模板，镜像属于应用 compose 模板；这里不写第二份。
# 只有应用自己的模板需要从运行目录 .env 取镜像时，才由应用在 bootstrap 里补这两行。
# APP_IMAGE=
# WEB_IMAGE=

# --- 端口（宿主只发布回环，对外由站点/AIO 门户登记） ---
APP_PORT={{APP_PORT}}
WEB_PORT={{WEB_PORT}}
WEB_LISTEN={{WEB_PORT}}
BACKEND_UPSTREAM=127.0.0.1:{{APP_PORT}}

# --- 运行目录 ---
DEPLOY_DIR={{DEPLOY_DIR}}
# 应用进程环境：compose 走 .app.env；systemd 通常就是运行目录的 .env
APP_ENV_FILE={{APP_ENV_FILE}}
