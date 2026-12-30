# 0021 Derived parameters

- Status: Accepted
- Date: 2026-11-20
- Amends: [ADR 0013](0013-expressions-of-parameters.md), a parameter may be an expression of other parameters

## Context

Every number of a command may be an expression of the parameters, but a parameter itself is a number. So a value that several fields use, e.g. the total height of a sandwich spring, is written as a formula in each of them, and a change of the formula is a change of all of them. ADR 0013 left it for later, since it needs an order of evaluation and a check of cycles.

## Decision

- **A derived parameter is a `parameter.add` whose `value` is an expression,** e.g. `"value": "layers * height + (layers - 1) * sheet"`. It is computed, not set, so it has no range and no step.
- **The derived parameters are evaluated in the order of their dependencies,** wherever they stand in the command list. The other fields follow with the values of all parameters.
- **A cycle is a problem of every parameter in it.** What uses a parameter with a problem gets no message of its own, so only the cause is reported.
- **The script** defines the derived parameters after the free ones, as their expressions as written:

  ```python
  layers = 3
  height = 8.0  # mm
  sheet = 2.0  # mm
  total_height = layers * height + (layers - 1) * sheet  # mm
  ```

- **Deleting a used parameter** leaves a problem at the derived one, the rule of ADR 0013 for all expressions.
- **Mesh and material scripts** get the derived parameters as variables. The dialog of the parameters shows them without a slider, and agents cannot set them.

## Consequences

- A value that several fields use has one formula in one place.
- Every reader of the `value` of a parameter has to take the resolved value, not the one of the command.
- The order of the dependencies and the cycles are implemented twice, in Python and in TypeScript.

## Alternatives

- **A field `expression` beside `value`:** two fields for one number, and a stale `value`.
- **A command of its own:** another kind in the browser, the references and the tools of agents, for the same use.
- **The order of the command list:** simpler, without cycles, but parameters stand anywhere today, and an older derived parameter could not use a new free one.
- **Blocking the delete of a used parameter:** stricter, but a second rule beside ADR 0013.
