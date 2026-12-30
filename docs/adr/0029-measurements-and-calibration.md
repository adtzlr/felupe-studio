# 0029 Measurements and the calibration of materials

- Status: Accepted
- Date: 2026-12-14

## Context

The parameters of a material usually come from tests of the load cases of its force-stretch curves ([ADR 0028](0028-force-stretch-curves-of-materials.md)). `ConstitutiveMaterial.optimize()` of FElupe fits them to stretches and normal forces per undeformed area.

Measured data rarely comes in this form. A test machine exports force and displacement, or strain and stress, as a CSV file with header rows, often with a semicolon and a decimal comma, thousands of rows and loading cycles. A new test gives a new export of the same layout.

`optimize()` fits every argument of a material, also those that uniaxial data cannot determine, e.g. the bulk modulus.

## Decision

- **A measurement is a CSV file next to the project,** with a command of its own, `measurement.import`. The file stays as it comes from the lab, and the command says how to read it: the load case, the columns, their quantities, and the gauge length and the area to convert them.
- **A measurement is an object of its own,** not a field of a material. One test can be compared with several materials, and one material can be fitted to several load cases.
- **Python reads and converts the file at every use,** with the same rules for the app, the agents and the fit. The format of the file is detected unless the command gives it.
- **The chart of a material shows the measurements** as points in the color of their load case.
- **The fit is an action of a material, not a command.** Its result is shown first, and *Apply* writes the values into the `material.add` command as one undo step.
- **Every parameter is fitted or held.** The bulk modulus and the parameters of the Mullins effect are held by default, and so is a parameter with an expression, which a fitted value would replace.
- **A material without the Mullins effect is fitted on the loading branches only.**

## Consequences

- A new export of the same layout replaces the file, and the conversion stays recorded in the project.
- The detection of the format is a heuristic. The properties show what was detected, and the command can overrule it.
- How the parameters were found is not part of the project, only their values.
- Not supported: other load cases, data over the time, and the fit of strain-based, time-dependent and history-dependent materials.

## Alternatives

- **The data inside the project file:** self-contained, but not the file of the lab, and the conversion would not be recorded.
- **Pasted values:** simple, but without the file and the conversion.
- **Columns by their header names:** the names differ between machines and languages and may repeat.
- **An option of FElupe to hold parameters:** cleaner, but the app can already pass the held ones as fixed arguments.
