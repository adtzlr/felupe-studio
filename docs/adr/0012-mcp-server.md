# 0012 An MCP server for AI agents

- Status: Accepted
- Date: 2026-11-18

## Context

AI agents call the tools of servers of the Model Context Protocol (MCP). An MCP server is a local process (stdio) or one behind HTTP. The command list is already the API of the app: a schema, a validation, the code generation, the runner and the results are in the package `felupe_studio`, which runs in CPython too ([ADR 0003](0003-command-interpretation.md)). The web app is static and cannot be an MCP server, and a server backend is a non-goal of FElupe Studio.

## Decision

- **A local, headless MCP server,** `felupe-studio-mcp`, with the transport stdio. It is the optional dependency `felupe-studio[mcp]` and runs with CPython. Nothing is hosted, and the web app does not depend on it.
- **The project file is the shared state.** The server builds and solves a project in a folder, and the user opens the saved project in the app.
- **Few generic tools that follow the schema,** e.g. `schema`, `add_command`, `check`, `solve`, `results`. A command that does not fit its schema is not added; the other problems are issues to fix, like in the app.
- **Scripts of a project run only if the server wrote them,** or copied them from a sample, or with the flag `--allow-scripts`. They run with the rights of the user, without the sandbox of the browser.

## Consequences

- An agent writes commands from the schema, fixes them by the messages of the validation, solves with the runner of the app and reads structured results.
- A new command needs no new tool.
- The agent and the user do not see the same model at the same time. That is the agent bridge ([ADR 0015](0015-agent-bridge.md)).
- One project at a time.

## Alternatives

- **No server, the agent edits the project file and runs the exported script:** possible, but without the validation, the schema as documentation, structured results and the samples.
- **One tool per command:** dozens of tools that duplicate the schema.
- **A server in the web app** (WebMCP, a proposal): no local process, but not available in browsers yet.
