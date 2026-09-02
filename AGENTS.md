# Repository Rules

Code Studio is a reusable framework. Source packages, configuration, migrations, examples, and generated artifacts must remain independent of any consuming company, application, or deployment.

Structured metadata is the source of truth. Generators must be deterministic, sorted, independently testable, and must never patch generated output by hand. Runtime code may depend on standard protocols and public libraries, but not on a consuming repository.

Applications own application metadata. Libraries own their metadata contributions and generated code. A consuming application may inspect dependency metadata but must not mutate it.

Feature packages require a `README.md`. Keep models and implementations separate, prefer internal visibility for non-public types, and keep Ktor Controllers limited to transport orchestration. Every `call.respond*` invocation must be a standalone statement receiving an already prepared value.

Do not introduce Hutool, FastExcel, AutoPoi, or business-specific Excel wrappers. Apache POI is permitted only at the workbook format boundary.

## Frontend Component Sources

The current Studio frontend is React. Run shadcn CLI only in `packages/ui`; its unmodified upstream components belong in `packages/ui/src/components/generated/shadcn`, and `packages/ui/components.json` must keep its `ui` alias pointed there. Consumer applications, including `console`, import those components only through `@platform/ui` export paths.

`ui` is the legacy Vue implementation retained as a migration backup. Do not add features there, install or upgrade components there, or treat it as the source of React components.

Keep handwritten cross-feature compositions in capability-named `components/composed/<component-name>` directories with implementation, types, tests, and a `README.md` together. Keep feature-only components in their feature directories. Do not alter generated shadcn components or mix handwritten behavior into them.

When a Studio change modifies a module reused across repositories, contribute the generic change upstream through a dedicated pull request. Keep only host adaptation and non-generalizable application behavior in Studio; after the upstream PR merges, update the consumed version or reference here.
