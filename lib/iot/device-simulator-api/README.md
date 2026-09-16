# Device simulator contracts

Agent 接入与维护指南：[AGENTS.md](AGENTS.md)。

Protocol-neutral configuration and lifecycle contracts. No web framework, database, dependency injection container or protocol SDK is required. Implement `DeviceSimulator` to add a server engine; consumers use the same `start`, `update` and `stop` operations for every protocol.
