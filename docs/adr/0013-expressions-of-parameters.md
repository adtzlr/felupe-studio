# 0013 Expressions of parameters

- Status: Accepted
- Date: 2026-11-18
- Amended by: [ADR 0021](0021-derived-parameters.md), a parameter may be an expression of other parameters

## Context

Parameters (`parameter.add`) are named numbers of a model. Only mesh scripts use them ([ADR 0009](0009-mesh-scripts.md)), so a parametric model stops at its mesh: a ramp or a point set cannot follow the height of a spring.

The numbers of the commands are read in many places: the code generation, the validation in Python and in TypeScript, the viewer, the forms and the MCP server. The app needs the values before Python is loaded. The schema has about 80 number fields, and it describes the file format for the app, the package and agents.

## Decision

- **A string in place of a number is an expression,** e.g. `"end": "0.25 * layers * height"`. A number field never held a string, so no marker is needed.
- **A small grammar, the same in Python and TypeScript:** numbers, names of parameters, `+ - * / **`, parentheses, `pi` and a few functions, e.g. `sqrt`, `sin`, `min` and `round`. Both sides parse it with the same recursive-descent parser, without `eval`. Shared cases compare the values and the messages.
- **Every number of a command may be an expression,** except numbers that name things (a tag, the ids of points), the decimals of a merge, and the numbers of a parameter itself.
- **The schema says so:** such a field has the types `["number", "string"]`, and its bounds apply to the number.
- **The validation has three stages:** the schema, the expressions (syntax, names, finite values, integers, bounds of the fields), then the other rules on the **resolved** command list with the values.
- **The script has the expression as written,** e.g. `fem.math.linsteps([0, (0.25 * layers * height)], num=10)`, over the parameters as variables at its top.
- **The app keeps two lists:** the commands as written (the store, the files, the forms) and the resolved ones (the viewer, the validation, the checks).
- **Renaming a parameter renames it in the expressions.** Deleting a used one leaves an issue.

## Consequences

- A model is parametric beyond its mesh, and the script stays readable.
- Every reader of a number has to choose the right list. The generated TypeScript types make it explicit: `number | string` as written, `number` resolved.
- The grammar is implemented twice, and a new function needs both sides and a shared case.
- The units of an expression are not checked. It takes the unit of its field.

## Alternatives

- **An object `{"=": "…"}` or a leading `=`:** unambiguous, but verbose, and a string is unambiguous already.
- **Only some fields:** less work, but surprising in a form, and every exception needs a rule.
- **`eval` of Python with restricted globals:** unsafe, and the app needs the values without Python.
- **Evaluation in the worker only:** the app needs the values before the runtime is loaded, and without a round trip.

## Amendments

- 2026-12-07: The function `round()`, which rounds a half up in both languages.
