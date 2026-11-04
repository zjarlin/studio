services:
  application:
    image: eclipse-temurin:21-jre
    init: true
    restart: unless-stopped
    environment:
      - KTOR_ENV
      - PORT
      - API_PREFIX
      - DB_JDBC_URL
      - DB_USERNAME
      - DB_PASSWORD
      - JWT_SECRET
      - CAPTCHA_ENABLED
      - CAPTCHA_TYPE
      - CAPTCHA_WATER_MARK
      - STUDIO_ENABLED
      - TOKEN_VALIDATION
      - REST_PERMISSION_VALIDATION
    ports:
      - "${PORT:-48080}:${PORT:-48080}"
    volumes:
      - type: bind
        source: "${APPLICATION_ARTIFACT:?APPLICATION_ARTIFACT must be an absolute executable JAR path}"
        target: /app/application.jar
        read_only: true
    command: ["java", "-jar", "/app/application.jar"]
