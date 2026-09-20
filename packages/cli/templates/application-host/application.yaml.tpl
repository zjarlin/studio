ktor:
  deployment:
    host: "$HOST:127.0.0.1"
    port: "$PORT:48080"
  application:
    modules:
      - "{{PACKAGE_NAME}}.ApplicationKt.module"
