FROM eclipse-temurin:21-jre

WORKDIR /app

ARG APPLICATION_MODULE
COPY build/tasks/_${APPLICATION_MODULE}_executableJarJvm/*-jvm-executable.jar /app/application.jar

ENV KTOR_ENV=prod

ENTRYPOINT ["java", "-jar", "/app/application.jar"]
