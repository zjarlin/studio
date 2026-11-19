# 应用进程环境（只含容器需要看到的变量；由 deploy.sh 经 compose env_file 注入）。
KTOR_ENV={{APPLICATION_PROFILE}}
# 容器内必须绑 0.0.0.0：绑 127.0.0.1 时宿主端口映射（docker-proxy）连不进去。
# 宿主侧仍只发布 127.0.0.1:${APP_PORT}，不对外暴露。
HOST=0.0.0.0
PORT={{APP_PORT}}
API_PREFIX=/admin-api
DB_JDBC_URL=jdbc:postgresql://postgres:5432/{{APPLICATION_ID_DB}}
DB_USERNAME={{APPLICATION_ID_DB}}
DB_PASSWORD=change-me
DB_SCHEMA=public
JWT_SECRET=change-me-32-bytes-minimum-secret
CAPTCHA_ENABLED=true
CAPTCHA_TYPE=blockPuzzle
CAPTCHA_WATER_MARK={{APPLICATION_ID}}
TOKEN_VALIDATION=true
REST_PERMISSION_VALIDATION=false
PUBLIC_BASE_URL=
# 周期任务总开关（可选，默认 true）：驱动已发布规则每 30 秒自动求值。
# SCHEDULED_JOBS_ENABLED=true
# 统一日志采集开关（可选，common.yaml 已给默认值）。生产降采样示例：
# SYSTEM_LOG_ENABLED=true
# SYSTEM_LOG_API_LOG_ENABLED=true
# SYSTEM_LOG_SAMPLE_RATE=0.2
# 管理员登录密码的 BCrypt 摘要（由 init 生成或运维重设），不是明文。
ADMIN_PASSWORD_HASH={{ADMIN_PASSWORD_HASH}}
