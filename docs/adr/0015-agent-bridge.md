# 0015 An agent bridge to the open app

- Status: Accepted
- Date: 2026-11-18

## Context

The MCP server ([ADR 0012](0012-mcp-server.md)) works on a project in a folder, so the agent and the user do not see the same model at the same time. The app of `felupe-studio serve` ([ADR 0014](0014-local-python-runtime.md)) is connected to a local process already, with a token and checks of the origin. The model of the open app lives in the browser: the commands with their history, the validation, the files, the jobs and the view.

## Decision

- **The bridge is part of `felupe-studio serve`:** with `--agent`, it offers an MCP endpoint (Streamable HTTP). The stdio server stays for headless work.
- **The open app is the session.** The user connects one tab with *Help ▸ Connect an agent*. The server forwards the tool calls to this tab over a second WebSocket, and the app answers them with its own store, validation, runner and viewer.
- **The tools have the names and the answers of ADR 0012** where they fit. Tools for the open app come on top: the selection, the view and a picture of it.
- **A change of the agent is one undo step** in the history of the model.
- **Scripts of the agent run after the user agrees,** since they run with the rights of the user.
- **Security:** the endpoint needs the token and accepts no browser origins.
- **No locking:** the calls run one after the other, between the actions of the user. A call on a deleted object fails with the message of the app.

## Consequences

- The agent and the user work on one model. The user sees every change and can undo it.
- The tools exist twice, in Python on a project folder and in TypeScript on the open model. Shared cases and one source of their descriptions keep them the same.
- The app on GitHub Pages has no bridge.
- One tab at a time, and the user saves the project.

## Alternatives

- **A bridge of the stdio server with a WebSocket of its own:** a second local server, and the app on GitHub Pages would need Private Network Access to reach it.
- **The model in the server, mirrored to the app:** two copies of the commands and their history, and every change of the user would need Python.
- **Jobs of the agent in the server:** the app already solves with the local Python and shows live results.
- **WebMCP** (a proposal): no local process, but not in browsers yet. The tools of the app would carry over.
