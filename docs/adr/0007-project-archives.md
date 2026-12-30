# 0007 Project archives

- Status: Accepted
- Date: 2026-11-11

## Context

A project file (`*.felupe.json`) references its files by name; their content is next to it. To open a project on another computer, the project file and all of its files have to be passed on and opened together.

## Decision

A **project archive** is one file `<name>.felupe.zip`, a plain ZIP file that any tool can open.

- At its root are the unchanged project file and the files under the names that the commands use. Optionally it has the FElupe script `<name>.py`, so the unpacked folder runs with `python <name>.py`.
- It has no manifest, since the project file names its files, and no results, which are solved again.
- The same project gives the same bytes: a fixed time, order and compression of the entries.
- Reading accepts what users zip themselves: one top-level folder is stripped, and hidden files are skipped. Absolute paths, `..` and more than one project file are errors.
- ZIP is read and written with [fflate](https://github.com/101arrowz/fflate) (MIT, no dependencies, 7 kB gzipped), loaded on demand.

## Consequences

- A project is passed on, opened and saved in one step. The project file stays the format for version control, as text that diffs well.
- Every kind of file next to a project goes into the archive without a change of the format: mesh files, scripts ([ADR 0009](0009-mesh-scripts.md), [ADR 0025](0025-user-defined-materials.md)), measurements ([ADR 0029](0029-measurements-and-calibration.md)) and tables ([ADR 0031](0031-tables-of-the-ramps.md)).
- The ZIP is built and read on the main thread. Files of tens of MB block the page for a moment.

## Alternatives

- **A ZIP container of our own** with `CompressionStream`: no dependency, but archives of other tools need data descriptors, ZIP64 and stored entries, which fflate has tested.
- **A JSON file with the files in base64:** one format less, but 33 % larger, not opened by other tools, and the unpacked project would not run with `python`.
- **A manifest** with versions and checksums: duplicates the project file.
