# Usage Metering

Quotas, usage events, aggregates, overage rules, billing snapshots for AI/SaaS/streaming.

**Status**: scaffold-only. Resources are declared and the plugin loads
into HOST_PLUGINS, but actions/events/jobs/workflows are TODOs. See
[docs/internet-products/01-todo.md](../../docs/internet-products/01-todo.md)
for per-plugin acceptance criteria.

## Resources

- `usage.meters`
- `usage.events`
- `usage.aggregates`
- `usage.quotas`
- `usage.overage-rules`
- `usage.billing-snapshots`

## Hard dependencies

- `auth-core`

## Author guide

Use `gutu-plugin-entitlements-core` as the canonical reference. Mirror
its structure: actions/, events/, jobs/, services/, tests/. Every action
returns `CommandResult<T>`; every state change emits a domain event via
`recordAudit`.
