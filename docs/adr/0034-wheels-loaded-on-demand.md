# 0034 Wheels loaded on demand

- Status: Accepted
- Date: 2026-11-26

## Context

The worker loads the wheels of the app at its start. Some of them are needed by a few models only: tensortrax for its materials and those of files ([ADR 0025](0025-user-defined-materials.md)), and felupe-contact for a contact between bodies ([ADR 0026](0026-contact-between-bodies.md)). Loading and importing them at every start makes all users wait.

## Decision

- **A wheel may be lazy** (`"lazy": true` in `config.wheels` of `app/package.json`). The worker loads it before the first run that needs it, and keeps it.
- **Python decides whether a command list needs it** (`LAZY_WHEELS` of `felupe_studio.runner`), since it knows the models of the registry and the commands of the script.
- **A lazy wheel is still a dependency of the package,** so the local runtime and the MCP server have it installed.

## Consequences

- A model that needs no lazy wheel starts and runs without it. The first job that needs one waits for it, once per tab.
- The bytecode cache ([ADR 0017](0017-bytecode-cache.md)) has to cover modules that come after the start.
- A new lazy wheel needs its entry in `package.json` and its test in `LAZY_WHEELS`. A test compares both lists.

## Alternatives

- **Every wheel at the start:** simpler, but slower for the models that need none of them.
- **A list of the models in the app:** the app would have to know which materials and commands need which package.
