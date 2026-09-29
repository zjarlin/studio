# Shared Build Configuration

Reusable application and library templates belong to this repository. Studio modules resolve
these files relatively and must not depend on a consuming workspace's templates.
The version catalog contains all aliases required by registered Studio modules.

Consuming workspaces apply `//studio/build-config/<capability>.module-template.yaml`.
Templates reference each other relatively and are named by capability:

| Template | Responsibility |
| --- | --- |
| `kotlin-jvm` | Kotlin version and JVM toolchain |
| `common-jvm` | JVM layout, repositories, compiler policy, and tests |
| `common-kmp` | Multiplatform compiler and test defaults |
| `dependency-injection` | Dependency injection API and annotations |
| `persistence` | Persistence API and model processing |
| `http-contract` | HTTP contract and OpenAPI compilation |
| `http-server` | HTTP server runtime, dependency injection, logging, and server tests |
| `code-studio` | Metadata source generation and workspace integration |
