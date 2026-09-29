app:
  name: "{{APPLICATION_ID}}"
  identity:
    mode: LOCAL
  authentication:
    provider: database
  admin:
    userId: 1
    tenantId: 1
  web:
    apiPrefix: "$API_PREFIX:/admin-api"
  database:
    jdbcUrl: "$DB_JDBC_URL"
    username: "$DB_USERNAME"
    password: "$DB_PASSWORD"
    migrationsEnabled: true
    migrationValidateOnMigrate: true
    migrationOutOfOrder: false
  jwt:
    secret: "$JWT_SECRET"
  security:
    tokenValidation: true
    restPermissionValidation: true
  captcha:
    enabled: "$CAPTCHA_ENABLED:true"
    type: "$CAPTCHA_TYPE:blockPuzzle"
    waterMark: {{CAPTCHA_WATERMARK}}
  cache:
    cleanupSchedule: "0 15 * * * *"
  objectStorage:
    type: pg
