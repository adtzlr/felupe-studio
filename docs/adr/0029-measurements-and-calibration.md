# 0029 Measurements and the calibration of materials

Status: Accepted

## Context

The properties of a hyperelastic material show its force-stretch curves of the load cases uniaxial (`ux`), planar shear (`ps`) and biaxial (`bx`) (ADR 0028). The parameters of a material usually come from tests of the same load cases: `ConstitutiveMaterial.optimize(ux=[λ, P], ps=..., bx=..., incompressible=..., relative=...)` of FElupe fits them to the stretches `λ = l/L` and the normal forces per undeformed area `P = N/A` of a test (#646).

Measured data rarely comes in this form. A test machine exports force and displacement, or engineering strain (often in %) and stress, as a CSV file with header rows, a semicolon and a decimal comma (Excel in German), with thousands of rows, often with loading and unloading cycles. A new test of the same specimen gives a new export of the same layout.

`optimize()` fits every keyword argument of a material (`umat.kwargs`), also the bulk modulus and the parameters of the Mullins effect, which uniaxial data cannot determine.

## Decision

- **A measurement is a CSV file next to the project, like a mesh file** (ADR 0007), with a command of its own, `measurement.import`:

  ```json
  {"command": "measurement.import", "name": "tension", "file": "tension.csv",
   "load_case": "ux",
   "x_column": 2, "x_quantity": "displacement", "gauge_length": 50,
   "y_column": 3, "y_quantity": "force", "area": 20}
  ```

  - The file stays as it comes from the lab. It is chosen in the properties, kept in the browser and in project archives, and a missing file is an issue of the measurement, like a mesh file.
  - A measurement is an object of its own (the group *Measurements* in the browser, the tab *Materials* of the ribbon), not a field of a material: one test can be compared with several materials, and one material can be fitted to several load cases.
  - The schema version stays 4: the command is additive.
- **The command says how to read the file:**
  - the load case: `ux`, `ps` or `bx`;
  - the columns of the horizontal and of the vertical axis, counted from 1 (`x_column`, `y_column`);
  - the horizontal axis (`x_quantity`): the stretch `λ`, the strain `ε` (`λ = 1 + ε`), the strain in % (`λ = 1 + ε/100`) or the displacement `Δl` with the gauge length `L` (`gauge_length`, `λ = 1 + Δl/L`);
  - the vertical axis (`y_quantity`): the nominal stress `P`, or the force `N` with the undeformed cross section `A` (`area`, `P = N/A`), times a `factor` for other units, e.g. 1000 for kN in a model in N;
  - the format of the file (`delimiter`, `decimal`, `skip_rows`), detected without them.
  
  The gauge length, the area and the factor may be expressions of the parameters, in the units of the model (`model.settings`).
- **Python reads and converts the file at every use** (`felupe_studio.measurements`), with the same rules for the app, the MCP server and the fit:
  - The text is UTF-8 (with or without a byte order mark) or Latin-1.
  - The delimiter is the one of `;`, tab, `,` and spaces that splits the most of the first 100 rows into the same number of numbers. The decimal comma is detected in a file that is not delimited by commas: a number has a comma and no point.
  - The rows before the first row of numbers are the header; its last row names the columns, with the row before it if it has as many fields (names and units, e.g. `Kraft (kN)`).
  - Rows with a missing or non-numeric value in one of the two columns are dropped.
  - The data is reduced to at most 200 points along its path in the plane of the normalized stretch and stress. The reversals of the stretch stay, so cycles keep their order and their peaks.
- **A request `inspect-measurement`** answers the command (with the values of its expressions) with what the file has, like `inspect-mesh`: the detected format, the names of the columns, the number of rows and of the used rows, and the reduced points of the load case, or an error, e.g. a column that is not in the file. The properties of a measurement show them, with the chart of its points.
- **The chart of the curves of a material shows the measurements of the project** as points in the color of their load case (ADR 0028). So a material is compared with the tests before and after a fit.
- **The fit** is an action of a material, not a command: a section *Fit to measurements* below the chart of its curves, shown when the project has read measurements. Python fits with `optimize()` (`felupe_studio.fit`, the request `fit-material`) on the measurements checked for the fit, with absolute or relative residuals, and answers the fitted values with their standard deviations, the root mean square of the residuals and the number of points by load case. The chart shows the curves of the fitted values dashed; *Apply* replaces the values of the `material.add` command as one undo step, *Discard* drops them. A fit of a material that changed meanwhile is dropped.
  - Every parameter of the material has a checkbox, whether it is fitted or held. By default the parameters of the model are fitted; the bulk modulus, the Lamé parameter `lmbda` of `NeoHookeCompressible` and the parameters of the Mullins effect are held. A parameter given by an expression is held, and its checkbox is disabled, since a fitted value would replace the expression. A list parameter (Ogden) is fitted or held as a whole.
  - The material of the fit has the fitted parameters as its keyword arguments and the held ones otherwise: a function of tensortrax (`fem.Hyperelastic`, also with the Mullins effect) takes the held ones by `functools.partial`; a class (`fem.NeoHooke`, `fem.NeoHookeCompressible`) and `& fem.Volumetric(bulk=...)` keep all their arguments in `kwargs`, so the held keys are removed from `kwargs` of the material of the fit. No change of FElupe is needed.
  - A material with a bulk modulus is fitted compressible (`fem.ViewMaterial`), as its curves are drawn.
  - A material without the Mullins effect is fitted on the loading branches of cyclic data only, as usual: the points up to the first reversal of the stretch, and later only those that move away from the undeformed stretch 1 (`|λ - 1|` grows), in tension and in compression. A material with the Mullins effect is fitted on the whole path.
- **The curves of a material cover the stretches of the measurements** of their load case: the request `material-curves` takes their `ranges`, and the stretches of a load case are extended to them with the same density.

## Consequences

- A project of measurements is portable like one of meshes: the archive has the CSV files, and an opened project asks for the files that are missing.
- A new export of a test with the same layout replaces the file, and the measurement is read again.
- A file is read in Python at every change of the command or the file: in Pyodide, a file of 10,000 rows takes a few milliseconds.
- The detection is a heuristic. A file that it reads wrongly is read with `delimiter`, `decimal` and `skip_rows`.
- Not in this decision: measurements of other load cases (e.g. simple shear, volumetric compression), time-dependent data (the times of `optimize()`), and the fit of strain-based materials.

## Alternatives

- **The data inside the project file** (`stretch` and `stress` as lists of a command): self-contained and simple to validate, but not the file of the lab, a new export would be imported again, and the conversion would not be recorded.
- **Pasted values only:** simple, but without the file and without a record of the conversion.
- **A column by its header name:** the names of exports differ between machines and languages and may repeat; the properties show the names next to the numbers instead.
- **An option of FElupe to hold parameters** (`optimize(..., parameters=[...])`): cleaner, but the material of the fit already does it with `functools.partial` and `kwargs`.
