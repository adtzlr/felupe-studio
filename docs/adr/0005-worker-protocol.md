# 0005 Worker protocol

- Status: Accepted
- Date: 2026-11-09

## Context

Pyodide and FElupe run in a web worker, so that the user interface stays responsive. The main thread and the worker exchange messages.

## Decision

- The main thread sends requests with an `id`. The worker answers with messages of the same `id`: the progress, then a result or an `error` with its message and its traceback.
- `app/src/worker/protocol.ts` defines all messages.
- Large arrays (points, cells, point and cell data) are sent as transferable typed arrays, without a copy.
- Cancelling a job terminates the worker and starts a new one, because Pyodide cannot interrupt running Python code otherwise.

## Consequences

- The protocol does not depend on Pyodide. The local Python runtime answers the same messages over a WebSocket ([ADR 0014](0014-local-python-runtime.md)).
- A cancelled job costs a new start of Pyodide, and the client has to write its files into the new worker.

## Alternatives

- **Interrupts by a `SharedArrayBuffer`:** need the headers of cross-origin isolation, which GitHub Pages does not set.

## Amendments

- 2026-12-30: The list of the messages is in `protocol.ts` only. The table of this record had the six of the first version.
