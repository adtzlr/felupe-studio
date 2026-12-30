# 0001 License

- Status: Accepted
- Date: 2026-11-09

## Context

felupe-studio is a GUI for FElupe. FElupe is licensed under GPL-3.0-or-later and is loaded at runtime (Pyodide). The GUI reuses code of FElupe, e.g. the WebGL viewer ([ADR 0004](0004-viewer.md)).

## Decision

felupe-studio is licensed under GPL-3.0-or-later, the same license as FElupe.

## Consequences

- Code can move freely between FElupe and felupe-studio without relicensing.
- A deployed build that bundles FElupe and felupe-studio is distributed under one license. The app has to link to its source code.
- Contributions are accepted under GPL-3.0-or-later. The code cannot be used in closed-source software.

## Alternatives

- **MIT for the GUI:** every file copied from FElupe would need an extra grant by all of its authors, and the bundled app would still contain GPL code.
