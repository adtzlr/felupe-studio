# Architecture decision records

A record says what was decided, why, and what else was considered. How it is implemented is in the code and in the [docs](../commands.md).

## When to write one

A decision gets a record if it shapes more than one part of FElupe Studio (the schema, the script, the runtimes, the file formats, a dependency) or is hard to take back, and if somebody will ask later why it was made. The record comes with the pull request of the change, or before it.

No record is needed for what follows from a decision, e.g. a new tool or a new material of a registry, for a fix, or for a choice within one module.

## How to write one

- Copy the [template](template.md) and take the next number. Numbers and file names stay forever, since the code and the docs refer to them.
- One decision per record, in at most 1000 words. The consequences name the drawbacks too, and an alternative has the reason why it was not taken.
- The *Context* is the situation at the date of the record. The *Decision* and the *Consequences* describe what holds today.

## How a record changes

| Change | What to do |
| --- | --- |
| The decision is under discussion | *Status: Proposed*; *Accepted* with the merge of its pull request |
| The decision is extended or restricted | Update the text and add a dated line to *Amendments*, with what changed and why |
| A part of it is decided anew, with alternatives of its own | A new record with *Amends*, and *Amended by* in the old one |
| It is replaced | A new record with *Supersedes*, and *Status: Superseded* and *Superseded by* in the old one, whose text stays |
| Wording, links | Just change it |

`tests/test_adr.py` checks the form, the links and the table below.

## Records

| No. | Title | Date | Status |
| --- | --- | --- | --- |
| [0001](0001-license.md) | License | 2026-11-09 | Accepted |
| [0002](0002-frontend-stack.md) | Frontend stack | 2026-11-09 | Accepted |
| [0003](0003-command-interpretation.md) | Where commands are interpreted | 2026-11-09 | Accepted |
| [0004](0004-viewer.md) | Viewer source | 2026-11-09 | Accepted |
| [0005](0005-worker-protocol.md) | Worker protocol | 2026-11-09 | Accepted |
| [0006](0006-control-points.md) | Control points | 2026-11-10 | Accepted |
| [0007](0007-project-archives.md) | Project archives | 2026-11-11 | Accepted |
| [0008](0008-face-sets.md) | Face sets | 2026-11-12 | Accepted |
| [0009](0009-mesh-scripts.md) | Meshes made by scripts | 2026-11-12 | Accepted |
| [0010](0010-2d-models.md) | 2D models | 2026-11-13 | Accepted |
| [0011](0011-rigid-surfaces-and-contacts.md) | Rigid surfaces and contacts | 2026-11-13 | Accepted, amended by 0033 |
| [0012](0012-mcp-server.md) | An MCP server for AI agents | 2026-11-18 | Accepted |
| [0013](0013-expressions-of-parameters.md) | Expressions of parameters | 2026-11-18 | Accepted, amended by 0021 |
| [0014](0014-local-python-runtime.md) | A local Python runtime | 2026-11-18 | Accepted |
| [0015](0015-agent-bridge.md) | An agent bridge to the open app | 2026-11-18 | Accepted |
| [0016](0016-single-precision.md) | Single precision | 2026-11-18 | Accepted |
| [0017](0017-bytecode-cache.md) | A bytecode cache of Pyodide | 2026-11-18 | Accepted |
| [0018](0018-script-parts.md) | The script in parts, an emitter per command type | 2026-11-19 | Accepted |
| [0019](0019-mesh-tools.md) | Mesh tools | 2026-11-19 | Accepted |
| [0020](0020-brands.md) | Brands: own deployments | 2026-11-19 | Accepted |
| [0021](0021-derived-parameters.md) | Derived parameters | 2026-11-20 | Accepted |
| [0022](0022-cut-through-the-model.md) | A cut through the model | 2026-11-22 | Accepted |
| [0023](0023-results-of-a-file.md) | The results of a file | 2026-11-23 | Accepted |
| [0024](0024-formulations-of-the-sections.md) | The formulations of the sections | 2026-11-24 | Accepted |
| [0025](0025-user-defined-materials.md) | User-defined materials | 2026-11-25 | Accepted |
| [0026](0026-contact-between-bodies.md) | Contact between bodies | 2026-11-26 | Accepted |
| [0027](0027-start-from-a-job.md) | Start from a job | 2026-12-03 | Accepted |
| [0028](0028-force-stretch-curves-of-materials.md) | Force-stretch curves of the materials | 2026-12-14 | Accepted |
| [0029](0029-measurements-and-calibration.md) | Measurements and the calibration of materials | 2026-12-14 | Accepted |
| [0030](0030-the-time-of-the-steps.md) | The time of the steps | 2026-12-17 | Accepted |
| [0031](0031-tables-of-the-ramps.md) | Tables of the ramps of the steps | 2026-12-17 | Accepted |
| [0032](0032-stress-based-materials-of-tensortrax.md) | Stress-based materials of tensortrax | 2026-12-17 | Accepted |
| [0033](0033-rotation-points-of-rigid-surfaces.md) | Rotation points of rigid surfaces | 2026-12-29 | Accepted |
| [0034](0034-wheels-loaded-on-demand.md) | Wheels loaded on demand | 2026-11-26 | Accepted |
| [0035](0035-faer-as-the-default-linear-solver.md) | faer as the default linear solver | 2026-12-10 | Accepted |
