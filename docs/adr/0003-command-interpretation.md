# 0003 Where commands are interpreted

- Status: Accepted
- Date: 2026-11-09

## Context

Every action in the GUI is a command. The command list is saved as the project file, and it has to become a FElupe script that runs in the browser and can be exported.

## Decision

- The command schema is a JSON Schema (`python/felupe_studio/commands.schema.json`), the single source of truth. The TypeScript types are generated from it.
- The Python package `felupe_studio` of this repository turns a command list into a readable FElupe script: `felupe_studio.codegen(commands) -> str`.
- The same package runs in Pyodide (browser) and in CPython (tests, command line, local runtime).
- One command makes one named object of the model.

```
GUI action ──► command (JSON) ──► command list / project file
                                        │
                                        ▼
                     felupe_studio.codegen (Python, in Pyodide)
                                        │
                                        ▼
                         FElupe script ──► run in the worker
```

## Consequences

- Golden tests use plain pytest with the real FElupe: command list → script → run → compare with references.
- The exported Python script is what runs in the browser.
- The TypeScript side edits and validates commands, but never builds FElupe code.
- The rules of the validation exist twice, in Python and in TypeScript, because the app checks a model before Python is loaded. Shared cases (`tests/data/validation_cases.json`) keep both the same, down to the messages.

## Alternatives

- **Code generation in TypeScript:** the tests would need Node and Python, and two implementations of the knowledge about FElupe would drift apart.

## Amendments

- 2026-12-30: The schema is part of the Python package, not in a folder `schema/`. The second implementation of the rules is named as a consequence.
