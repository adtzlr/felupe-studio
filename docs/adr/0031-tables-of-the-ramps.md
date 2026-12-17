# 0031 Tables of the ramps of the steps

Status: Accepted

## Context

A ramped item of a step goes linearly from a value to another one in a number of increments, `fem.math.linsteps([start, end], num)`, the same `num` for all items of the step. A load history of a test or of a service load is a table, e.g. a displacement over the time with cycles, holds and different rates, exported by a test machine as a CSV file with header rows, a semicolon and a decimal comma. Without tables, it needs one step per segment (#684).

`fem.Step` takes any array per item of its ramp, one value (or one row) per substep. The measurements of the materials already read such files (ADR 0029).

## Decision

- **The table is a second way to give the values of the ramp of `step.add`**, not a new command:

  ```json
  {"command": "step.add", "name": "cycles",
   "ramp": {"table": {"file": "history.csv", "time_column": 1},
            "items": [{"target": "move", "column": 2, "factor": 0.001}]}}
  ```

  A command `step.table` would have the same sections, constraints, loads, boundaries, `switched_on` and held fields, and would be a step of the jobs and of their curves, so every place that handles a step (references, renames, the script, the rules, the tools of the agents, the viewer) would handle two commands for one difference: how the arrays of the ramp are made. FElupe has one `fem.Step` for both.
- **The table is a CSV file next to the project**, like a mesh file or a measurement (ADR 0007, ADR 0029): `ramp.table.file`, in archives and in the files of a sample, and in the keys of the kept states (#576). The schema version stays 5: the change is additive.
- **The rows are the substeps.** `ramp.num` is not given with a table (`if`/`then`/`else` of the schema); the increments are the rows minus one. The rows are not reduced: unlike a measurement for a chart and a fit, each row is a point of the load history.
- **An item takes a `column`** (counted from 1) instead of `start` and `end`, times an optional `factor`, an expression, e.g. for mm in a model in m. An item with several components takes one column for all of them or one per component, like the values of a ramp (#225, #421, #422). An item with `start` and `end` in a ramp with a table goes linearly over its rows.
- **The time of a step with a table** (ADR 0030) is its `duration` over the rows, or a column of the table, `ramp.table.time_column`, relative to its first row: `StepTimes(time_step, times=...)`. A time column is a duration: a model with one has a time.
- **The rules of reading are those of the measurements**: UTF-8 or Latin-1, the delimiter and the decimal comma detected unless given (`delimiter`, `decimal`, `skip_rows`), the header rows before the first row of numbers, the rows with a missing value in a used column dropped. They move from `felupe_studio.measurements` to a block of the helpers (`table_format()`, `table_columns()`, `read_table()`), which the script of a model with a table embeds; `measurements` takes them from there. So the app, the script and the measurements read a file in the same way.
- **The script reads the table once per step** at run time, the columns that it uses, `table_<step> = read_table("history.csv", columns=[2, 1])`, and passes its columns as the ramp, e.g. `0.001 * table_cycles[:, 0]`. The format is detected when the script runs, unless the command gives it: the code generation does not read files, and an exported script reads a new export of the same layout. `table_` is a reserved prefix of the names.
- **The validation** (shared cases) reports a column of an item of a step without a table, a table that no item and no time column uses, and the number of columns per component. A column that is not in the file is an error of the script when it runs.
- **The app** shows the fields of the table and the columns of the items in the form of the step (the form follows the schema, also its conditions with `if.required` and `else.required`), and the column of an item in the browser. The toggle *Table* of the ramp chooses between a linear ramp and a table: the rows of the items have the columns *Item*, *Start* and *End* without a table and *Item*, *Column* and *Factor* with one (registry `rowsBy`, a sample row of the rows by another field), and switching converts the rows (the first column instead of the start and the end value, or the end value 1 instead of the column and its factor). The properties of a step with a table choose its file like a mesh file, and Python reads it with the step (the request `inspect-table`, `felupe_studio.tables`): its format, its columns with the used ones marked, and a chart of the columns of the items times their factors over the time column or the substeps, of at most 2000 rows of a longer table. An error of the read, e.g. a column that is not in the file, blocks Solve like a mesh file. The arrows of the ramped boundaries take the last row of a column times its factor. The runner takes the number of substeps of a step from FElupe at run time, so the progress needs no change.

## Consequences

- A load history of a test runs as one step, with the time of its rows for time-dependent materials.
- A new export of the same layout replaces the file; the kept states of the jobs that use it are not reused.
- A project with a table needs its file, like a mesh file: a script without it fails when it runs.
- A name that starts with `table_` is reserved for the script. A project of an earlier version with such a name has a problem of its name.
- Not in this decision: an interpolation of a table to more or fewer substeps, a table per item, pasted values instead of a file, and tables of other quantities than the ramped items.

## Alternatives

- **A command `step.table`**: see above.
- **The values in the project file** (lists of numbers of the items): self-contained, but not the file of the test machine, a new export would be imported again, and long histories would make the project file large.
- **Reading the file in the code generation**, with the detected format in the script: the code generation of a command list would need its files and would fail without them, e.g. for a script exported from a project without its files; the script would not read a new export with another number of header rows.
