# 0004 Viewer source

- Status: Accepted
- Date: 2026-11-09

## Context

FElupe has a WebGL2 viewer without dependencies (`felupe/view/_backends/_webgl/viewer.js`, the plotting backend `"webgl"`). The GUI needs the same rendering in its viewport.

## Decision

- A pinned, unmodified copy of `viewer.js` is in `app/src/vendor/felupe-viewer/`, with a README that names the version of FElupe it was taken from.
- The app uses it only through an adapter (`app/src/viewer/`).

## Consequences

- The copy keeps the license of FElupe, which is that of felupe-studio ([ADR 0001](0001-license.md)).
- An update of the viewer replaces the copy and adjusts the adapter.
- What the viewer cannot do is made as data for it, e.g. a cut through the model ([ADR 0022](0022-cut-through-the-model.md)), or needs a change in FElupe.

## Alternatives

- **The file of the FElupe wheel in Pyodide:** the viewer would only be available after Pyodide has loaded.
- **A shared ES module in the repository of FElupe:** needs a stable API of the viewer first. Only the adapter would change.
