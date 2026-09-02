# Agent Library Architecture

## Boundary

`system-agent` is one built-in Library. It exposes a framework-neutral Responses boundary and keeps model-provider details inside adapters.

| Feature | Package | Responsibility |
| --- | --- | --- |
| conversation | `site.addzero.biz.system.agent.conversation` | conversations, messages, and history |
| response | `site.addzero.biz.system.agent.response` | Responses protocol, lifecycle, streaming, and execution |
| context | `site.addzero.biz.system.agent.context` | immutable page-context snapshots |
| definition | `site.addzero.biz.system.agent.definition` | agent definitions, prompts, and structured output |
| provider | `site.addzero.biz.system.agent.provider` | model discovery, connections, and encrypted credentials |
| tool | `site.addzero.biz.system.agent.tool` | tool discovery, policy, confirmation, and invocation |

Auxiliary implementation packages live below their owning feature. Public model and Service ownership comes from versioned low-code metadata; handwritten code is limited to behavior that metadata cannot derive safely.

## HTTP Contract

The public conversation surface is:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/v1/responses` | create foreground, streaming, or background response |
| `GET` | `/v1/responses/{response_id}` | read a stored response |
| `POST` | `/v1/responses/{response_id}/cancel` | cancel a background response |
| `POST` | `/v1/conversations` | create a persistent conversation |

There is no `/agent/chat` route or UI-message transport adapter. Studio and metadata assistance both use Responses. Standard lifecycle events remain compatible with Responses; repository-specific typed data is emitted only through the explicit `agent.data` extension.

## Request Flow

1. The HTTP adapter authenticates the request and creates trusted call context.
2. The context feature resolves an optional immutable snapshot and verifies ownership and expiry.
3. The response feature resolves conversation history and active tools.
4. Provider and tool adapters execute the model loop.
5. Typed lifecycle events are streamed or persisted.
6. Conversation and response records are updated transactionally.

Cancellation is owned by the Responses task manager. Foreground work follows request coroutine cancellation; background work uses the response identifier.

## Generation

The Library definition stores only feature code, name, description, and package. Its dependency determines the target module. The metadata reader collects entities, DTOs, contracts, dictionaries, and constants by package and target module.

HTTP custom operations use generated Service and Controller contracts. Internal non-HTTP SPI may use `SERVICE_ONLY`. Generated entity services reuse the shared CRUD executor; implementations do not copy CRUD methods.

Generated source is written under `<feature>/generated`. Handwritten contract implementations are written under `<feature>/service/impl` when a generated Service requires domain behavior.

## Runtime Wiring

Koin installs the Library through `response.configuration.AgentModule`. Tool contributors are aggregated as a list and resolved per request. No runtime code keeps a second tool catalog or feature catalog.

Provider-specific and orchestration-engine types are contained in provider, response execution, and tool adapter packages. Conversation, context, definition, and generated Service contracts do not expose those types.
