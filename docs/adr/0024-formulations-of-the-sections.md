# 0024 The formulations of the sections

- Status: Accepted
- Date: 2026-11-24

## Context

The formulation of a section says how FElupe solves it, e.g. `u` (displacements only) or `u-p-J` (nearly incompressible). It was an enum, and what a value means was spread over the code: branches in the script and its helpers, four rules in Python and in TypeScript, conditions in the schema, and labels in the app. More ways of `u-p-J` are coming, and each would add a branch to all of these places.

The material models had the same problem and became a registry in the schema.

## Decision

- **The formulations are a registry in the command schema:** `section.add` is a `oneOf` of one definition per formulation, with the properties that it takes.
- **A definition says what the formulation is:** its label, its menu and a hint when to use it, and in `x-felupe` the solid body, the fields, the cell types and the kind of material that it takes.
- **Python and the app read the definitions.** The script looks up a builder of the fields and of the solid body by their names. No code compares the value of a formulation; a test checks it.
- **One rule replaces four:** the material fits the formulation. Its message names the formulations of the registry that fit.
- **`u-p-J` chooses the way by the cell type** (*Automatic*). The explicit ways are formulations of their own: condensed per cell, mixed fields, and the three-field variation.

## Consequences

- A new formulation is a definition, and a builder if it needs one of its own. The form, the ribbon, the rule, the reference and the agents follow.
- The errors of the schema for a section are those of a `oneOf` and hard to read, so the rules have to give the readable messages.
- The sentences of the messages are per kind of material. A new kind needs its message in both languages.

## Alternatives

- **An enum with a table in the code:** a table per language to keep in step, and the properties of a formulation still need conditions in the schema.
- **A second property for the method of `u-p-J`:** means something for one value only, so the form and the schema need conditions again.
- **The meaning only in the helpers of the script:** the app and the rules would not know which materials a formulation takes.
