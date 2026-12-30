# 0030 The time of the steps

- Status: Accepted
- Date: 2026-12-17

## Context

A time-dependent material of FElupe, e.g. a viscoelastic one, takes the time increment. FElupe sets it with a time step item, `fem.TimeStep(items=[...])`: a ramped item of a step whose values are the absolute times of the substeps. A step without it keeps the time increment of the step before it.

FElupe Studio has no time. A step ramps its items over substeps.

## Decision

- **A step has a duration** (`ramp.duration`), linear over its increments. It may ramp no items, e.g. to hold its boundaries for relaxation. A step without a duration takes no time, so a time-dependent material responds instantaneously in it; a note says so.
- **The time of a step is relative to its start.** The helper `StepTimes` of the script adds the time at which the step begins.
- **One time step item for all solid bodies.** It passes the increment only to time-dependent materials, so the script does not need to know which ones are.
- **Every step of a model with a time updates the time item,** also one without a duration, so that no step keeps an old increment.
- **A model has a time only if it needs one:** a step with a duration, a time-dependent model of the registry, or a material of a file. The scripts of the other models have no time item.
- **The time item is part of the state of a job,** so a job that starts from another one ([ADR 0027](0027-start-from-a-job.md)) continues at its time.
- **Nothing is converted:** a time is in s, a viscosity in the unit of a stress times s.

## Consequences

- A step keeps its meaning when it is used in several jobs or after other steps.
- `StepTimes` relies on `fem.Step` evaluating the substeps in their order.
- The XDMF results have the times of the substeps if time passes, else their numbers.
- Scripts with a material of a file have a time item, whether the material needs it or not.
- The measurements have no times, so a time-dependent material is not fitted ([ADR 0029](0029-measurements-and-calibration.md)).

## Alternatives

- **Absolute times of the steps:** what FElupe takes, but wrong for a step that is used in another job or after a changed one.
- **A plugin of the jobs that sets the time at the start of a step:** the ramp would be relative, and a cutback at the first substep would interpolate between the times of two steps.
- **A time step item per step:** its first increment would be the time of all steps before it.
- **A time item only for the time-dependent solid bodies:** the materials of files are only known when the script runs.
