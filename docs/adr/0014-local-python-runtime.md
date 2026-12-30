# 0014 A local Python runtime

- Status: Accepted
- Date: 2026-11-18

## Context

The app runs Python in Pyodide in a web worker ([ADR 0005](0005-worker-protocol.md)). It needs no installation, but WebAssembly is slower than native NumPy and SciPy, the memory of a tab is limited, there is no PARDISO, and a mesh script cannot import tools like gmsh. The package `felupe_studio` runs unchanged in CPython.

A server backend is a non-goal. Browsers restrict a public page that connects to `localhost` (Private Network Access).

## Decision

- **One app, two runtimes.** Pyodide stays the default. `felupe-studio serve` starts a local server that serves the built app and runs Python with the CPython of the user. An app opened from it uses the local runtime; a page does not switch between the two.
- **The same protocol over a WebSocket.** The messages of `protocol.ts` are unchanged. A message with arrays is a binary frame of a JSON header and the buffers.
- **One Python process per connection,** with a temporary folder. *Cancel* ends the process, like it terminates the worker. The server itself runs no model code.
- **Security:** the server listens on `127.0.0.1`, needs a random token of the URL that it prints, and accepts only its own hosts and origin. Before the scripts of a project run, the app says that they run on this computer.
- **The wheel has the built app,** so the app and the package have the same version.

## Consequences

- Native speed with several threads, the memory of the machine, installed packages in the scripts, and PARDISO as a linear solver if it is installed.
- The app has a runtime interface with two clients. The rest of the app does not see the difference.
- Scripts of a project run with the rights of the user, not in a sandbox.
- What only one runtime has is an issue of the job there, not of the model.
- Not supported: several users, a remote machine, saving into a folder of the computer, and scripts that import modules next to the project file.

## Alternatives

- **The app on GitHub Pages connects to a local runtime:** Private Network Access asks for permissions that browsers still change, and the versions of the app and the package drift apart.
- **An HTTP API per call:** a second protocol, and the progress, live scenes and cancelling need a channel anyway.
- **The jobs in the server process:** a running job could only be stopped if it cooperates, and a crash would end the server.
- **`websockets` without Starlette:** the static files need a server of their own, and the MCP endpoint could not join it ([ADR 0015](0015-agent-bridge.md)).
- **A desktop app or a Jupyter kernel:** a package per operating system, or much more than the app needs.
