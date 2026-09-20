product: jvm/app

apply:
  - {{METADATA_TEMPLATE}}
  - //studio/build-config/http-server.module-template.yaml
  - //studio/build-config/persistence.module-template.yaml

dependencies:
{{DEPENDENCIES}}
{{CONTRIBUTOR_CONFIGURATION}}
settings:
  jvm:
    mainClass: {{MAIN_CLASS}}
  kotlin:
    allWarningsAsErrors: false
    compilerPlugins:
      - id: io.insert-koin.compiler.plugin
        dependency: $libs.koin.compiler.plugin
        options:
          compileSafety: "true"
          unsafeDslChecks: "true"
          skipDefaultValues: "true"
          moduleId: "{{MAIN_CLASS}}"
