ktor:
  deployment:
    host: "$HOST:127.0.0.1"
    port: "$PORT:48080"
  application:
    modules:
      - "{{PACKAGE_NAME}}.ApplicationKt.module"
app:
  name: "{{APPLICATION_ID}}"
  identity:
    mode: "LOCAL"
  authentication:
    # 数据库账号登录；外部 JWT 身份模式才需要改这里。
    provider: database
  admin:
    userId: 1
    tenantId: 1
    # 管理员密码的 BCrypt 摘要；首次初始化由 code-studio 写入，之后只允许改环境变量。
    passwordHash: "$ADMIN_PASSWORD_HASH"
  # 应用对外公开的基础访问地址，用于生成绝对链接与部署后自查。
  publicBaseUrl: "$PUBLIC_BASE_URL:http://localhost:48080"
  web:
    # HTTP API 统一路径前缀
    apiPrefix: "$API_PREFIX:/admin-api"
  database:
    jdbcUrl: "$DB_JDBC_URL"
    username: "$DB_USERNAME"
    password: "$DB_PASSWORD"
    # 应用业务数据 schema；部署时使用应用名。
    schema: "$DB_SCHEMA:public"
    migrationsEnabled: true
    migrationValidateOnMigrate: true
    migrationOutOfOrder: false
    migrationIgnoreMissing: "$DB_MIGRATION_IGNORE_MISSING:false"
  jwt:
    secret: "$JWT_SECRET"
  captcha:
    aesEnabled: "$CAPTCHA_AES_ENABLED:true"
    checkMinuteLimit: "$CAPTCHA_CHECK_MINUTE_LIMIT:60"
    enabled: "$CAPTCHA_ENABLED:true"
    frequencyLimitEnabled: "$CAPTCHA_FREQUENCY_LIMIT_ENABLED:false"
    getLockLimit: "$CAPTCHA_GET_LOCK_LIMIT:5"
    getLockSeconds: "$CAPTCHA_GET_LOCK_SECONDS:10"
    getMinuteLimit: "$CAPTCHA_GET_MINUTE_LIMIT:30"
    interferenceOptions: "$CAPTCHA_INTERFERENCE_OPTIONS:0"
    type: "$CAPTCHA_TYPE:blockPuzzle"
    verifyMinuteLimit: "$CAPTCHA_VERIFY_MINUTE_LIMIT:60"
    # 验证码图片水印；运行时使用 CAPTCHA_WATER_MARK（不是 CAPTCHA_WATERMARK）。
    waterMark: {{CAPTCHA_WATERMARK}}
  cache:
    cleanupSchedule: "0 15 * * * *"
  objectStorage:
    type: "pg"
