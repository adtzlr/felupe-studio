# 0031 Tables of the ramps of the steps

- Status: Accepted
- Date: 2026-12-17

## Context

A ramped item of a step goes linearly from a value to another one. A load history of a test is a table, e.g. a displacement over the time with cycles, holds and different rates, exported by a test machine as a CSV file. It would need one step per segment.

`fem.Step` takes any array per item of its ramp. The measurements ([ADR 0029](0029-measurements-and-calibration.md)) already read such files.

## Decision

- **A table is a second way to give the values of the ramp of `step.add`,** not a new command:

  ```json
  {"command": "step.add", "name": "cycles",
   "ramp": {"table": {"file": "history.csv", "time_column": 1},
            "items": [{"target": "move", "column": 2, "factor": 0.001}]}}
  ```

- **The table is a CSV file next to the project,** read by the rules of the measurements.
- **The rows are the substeps.** They are not reduced, since each row is a point of the load history.
- **An item takes a column and a factor** instead of a start and an end value.
- **The time of the step** ([ADR 0030](0030-the-time-of-the-steps.md)) is its duration over the rows, or a column of the table, relative to its first row.
- **The script reads the table when it runs,** with an embedded helper. The code generation reads no files.

## Consequences

- A load history of a test runs as one step, with its own times.
- A new export of the same layout replaces the file, also for an exported script.
- A column that is not in the file cannot be found by the validation of the commands. The app finds it when it reads the file and blocks *Solve*; a script fails when it runs.
- Not supported: more or fewer substeps than rows, a table per item, and pasted values.

## Alternatives

- **A command `step.table`:** every place that handles a step (references, script, rules, agents, viewer) would handle two commands for one difference, how the arrays of the ramp are made.
- **The values in the project file:** self-contained, but not the file of the test machine, and long histories would make the project file large.
- **Reading the file in the code generation:** it would fail without the files of a project, and an exported script would not read a new export with other header rows.
