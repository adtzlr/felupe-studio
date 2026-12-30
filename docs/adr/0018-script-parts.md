# 0018 The script in parts, an emitter per command type

- Status: Accepted
- Date: 2026-11-19

## Context

`codegen()` turns the command list into the FElupe script ([ADR 0003](0003-command-interpretation.md)). It has grown into one function of 559 lines with a cyclomatic complexity of 105, and a change of one section of the script means reading all of it. New command types and solvers are coming.

The script itself is fine. Users read and export it, and the golden tests compare it byte for byte.

## Decision

- **The script is a fixed sequence of parts** (`PARTS` of `codegen.py`), e.g. the parameters, the meshes, the materials, the sections, the boundaries, the steps and the jobs. A part is a function of the context that returns its lines, none if the model has nothing of it. Their order is the one in which FElupe needs its objects.
- **An emitter per command type** within a part, a function `(context, command) -> lines` in a registry.
- **The context is computed once:** the resolved commands by type, the analysis, the precision, the units and the sets that several parts use.
- **A helper is embedded only in scripts that need it,** by a table of blocks with their conditions. The text of the helpers is in `_helpers.py`.
- **Flat modules by topic,** since the Pyodide worker copies the package flat into the browser.
- **No function above a complexity of 15,** checked by ruff.

## Consequences

- A new command type is a new emitter in its part. A test checks that every command type has one.
- A new helper or condition does not change the scripts that do not need it, so the golden scripts of other models stay as they are.
- The code has more functions, and the way from a command to its lines goes through a registry.

## Alternatives

- **A builder of the syntax tree** (`ast.unparse`): loses the comments and the formatting of the script, and no formatter is available in Pyodide.
- **Templates** (e.g. Jinja): the wrapping of long calls, the lists and the dicts are logic, not text.
- **The order of the commands as the order of the script:** FElupe needs its objects in an order, e.g. the merge of the fields before the boundaries.
- **A subpackage `codegen/`:** the worker copies the package flat.

## Amendments

- 2026-12-30: The limit of about 400 lines per module is dropped. No check enforced it, and `jobs.py` has twice as many. The complexity of the functions is the limit.
