# 0017 A bytecode cache of Pyodide

- Status: Accepted
- Date: 2026-11-18

## Context

Even with the cache of the service worker, the import of FElupe and its dependencies is the largest step of the start on a phone (3.6 s). Neither the packages of Pyodide nor the wheels of PyPI contain bytecode, and Pyodide does not write it, so every start compiles about 740 modules again. With their bytecode, the step takes about half the time (1.85 s instead of 3.86 s in Node).

## Decision

- **The worker keeps the bytecode in IndexedDB** (IDBFS of Emscripten, `sys.pycache_prefix`). Python writes it for every module that it compiles, and reads it on the next start.
- **The sources get a fixed modification time** after they are unpacked, so the bytecode stays valid.
- **The key of a cache** is a hash of the version of Pyodide, the URLs of the wheels and the sources of `felupe_studio`. A new version starts a new cache and removes the others.
- **The cache is optional and never delays the start:** it is read while packages load and written in the background. Without IndexedDB or with an error, the worker starts without it.
- The local runtime ([ADR 0014](0014-local-python-runtime.md)) needs no change, since CPython writes its bytecode as usual.

## Consequences

- From the second start of a version on, the step takes 1.6 s instead of 3.6 s on a phone ([Benchmarks](../benchmarks.md#the-bytecode-cache-of-pyodide-49-adr-0017)).
- The first start of a version is not faster. It writes about 15 MB to IndexedDB.

## Alternatives

- **Wheels with bytecode, compiled at build time:** helps the first start too, but only for the wheels of the app. NumPy and SciPy come from the CDN without bytecode.
- **NumPy and SciPy with bytecode served by the app:** 17 MB more in the deployment, and a departure from the CDN of Pyodide.
- **Hash-based bytecode:** needs no modification times, but every module would be compiled twice on the first start.
- **A memory snapshot of Pyodide:** restores the whole heap, but is experimental, larger than 100 MB and tied to the exact build.

## Amendments

- 2026-12-30: The wheels loaded on demand, added to this record on 2026-11-28, have a record of their own: [ADR 0034](0034-wheels-loaded-on-demand.md).
