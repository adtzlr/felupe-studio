# 0030 The time of the steps

Status: Accepted

## Context

A time-dependent material of FElupe (`ConstitutiveMaterial.time_dependent is True`), e.g. the finite strain viscoelastic model `fem.Hyperelastic(fem.finite_strain_viscoelastic, mu=..., eta=..., nstatevars=6)`, takes the time increment `dtime` like the deformation gradient. A solid body passes its attribute `time_step` as `dtime` to its material, and raises an error without one (#683).

FElupe sets the time increments with a time step item, `fem.TimeStep(items=[...])`: a ramped item of a normal `fem.Step` whose values are the (absolute) times of the substeps. Before each substep it sets `time_step = t_new - t_old` of all its items. So every solid body with a time-dependent material must be one of its items, and a step without it keeps the time increment of the step before it. The cutback interpolates the values of the ramp, also the times, and restores the old time of the item by its checkpoint.

FElupe Studio had no time: a step ramps its items over substeps, and a user-defined function with `dtime` was rejected (#425).

## Decision

- **A step has a duration** (`ramp.duration`, a number or an expression, in s if the model has units): the time of the step from its start, linear over its `num` increments, like its ramped items. A step with a duration may ramp no items, e.g. a step that holds its boundaries for relaxation or creep (`ramp.items` may be empty then; a ramp without items and without a duration is an issue). A step without a duration takes no time: the time increments are zero, a time-dependent material responds instantaneously. Such a step of a section of a time-dependent model of the registry has a note, no issue (*step 'pull' takes no time, so the time-dependent material 'rubber' responds instantaneously in it.*).
- **The time of a step is relative to its start**, not an absolute time: a step keeps its meaning when it is used in several jobs, after other steps, or in a job that starts from the end of another job (#572). The script has a helper `StepTimes(time_step, duration=..., num=...)` of the ramp of the time step item: its values are the times of the step after the time of the time step item at its first substep, which it reads when the step evaluates that substep. So the ramp has absolute times as FElupe expects them, and the cutback interpolates them like any other value.
- **One time step item of the script with all solid bodies**, `time_step = fem.TimeStep(items=[solid_a, solid_b, ...])`, after the solid bodies and the other items, before the steps. A solid body passes the time increment only to a time-dependent material, so the script does not need to know which materials are time-dependent, also of the materials of files (ADR 0025), which are only known when the script runs.
- **Every step of a model with a time updates the time item** (`time_step: StepTimes(...)` in its ramp, also of a step without a ramp), so that no step keeps the time increment of the step before it.
- **A model has a time** if a step has a duration, a model of the registry is time-dependent (`"x-felupe": {"time_dependent": true}`), or a material is of a file. Other models have no time step item, and their scripts stay as they were.
- **The time step item is an object of the model**, outside of the part of the steps and the jobs: it is a part of the state of a job (`state_of()`, #572) and of a state that the runner keeps (#576), so a job that starts from another one continues at its time.
- **The first time-dependent model of the registry** is `FiniteStrainViscoelastic` (μ `mu`, η `eta`, optional K `bulk`, six state variables, `"nstatevars": 6` of its `x-felupe`), in a group *Viscoelasticity* of its own. A function of a file with an argument `dtime` without a value is time-dependent; its inspection says so (`time_dependent`, *· time-dependent* in the properties).
- **The units:** a time in s and a viscosity in the unit of a stress times s (e.g. MPa s), quantities `time` and `viscosity` of the schema; a parameter may be a time. Nothing is converted.

## Consequences

- The names `time_step` and `StepTimes` are reserved for the script.
- The golden cases with materials of files have the time step item in their scripts, with the same results. A new golden case `bar_viscoelastic_relaxation` pulls a viscoelastic bar and holds it.
- `StepTimes` reads the time at the start of a step at its first substep. `fem.Step` evaluates the substeps in order, from the first one, so this is the time at the end of the step before it, or of the state that the job starts from.
- **The force-stretch curves of a time-dependent model** (ADR 0028): `fem.ViewMaterial` needs the (absolute) times of the stretches of such a material, `ux=[stretches, times]`. Its load cases are loaded and unloaded from the undeformed state in three consecutive cycles (`CYCLES`), as the hysteresis of a cycle depends on the state of the cycles before it, at a constant stretch rate, like the docstring of `fem.finite_strain_viscoelastic`. The chart chooses the loading (`LOADING`, `loading_of()`): the *Amplitude* of the cycles, constant, `1 + 3 × (0 → max → 0 → min → 0)`, or increasing, `1 + (0 → (max-1)/3 → 0 → (min-1)/3 → 0 → 2(max-1)/3 → 0 → 2(min-1)/3 → 0 → (max-1) → 0 → (min-1) → 0)` (`cycles()`), the *Min. stretch* (0 < min ≤ 1, default 0.7) and the *Max. stretch* (≥ 1, default 2.5), and the *Stretch rate* (default 0.1 per unit time). A part of the amplitude zero is left out, e.g. the compression with the least stretch 1. Uniaxial and planar shear take these stretches, biaxial half of them, `1 + (λ - 1) / 2` (`HALF`), e.g. up to 1.75 like `fem.ViewMaterial`; all of them with 20 stretches per unit stretch, not extended to the stretches of the measurements. The times follow from the path of the stretches, `times(stretches, rate)`. The request `material-curves` takes the `loading`, the tool `material_curves` its keys as arguments, and both answer it. So the curves show the hysteresis and the rate dependence. A time-dependent model is not fitted (`fittable()`): the measurements have no times (ADR 0029).

## Alternatives

- **Absolute times of the steps** (`fem.math.linsteps([t0, t1], num)` with the times of the project): what FElupe takes, but a step that is used in another job, after other steps, or in a job that starts from another job would have the wrong times, and every step after a changed one would change.
- **A plugin of the jobs with `before_step`**, like `BoundarySwitch` (#393), that sets the time at the start of a step: the same, but the ramp of the time item would be relative, and the cutback would interpolate between the relative times of two steps at the first substep of a step.
- **A time step item per step:** each one with its own old time; a step would start at the time 0 of its item, so its first time increment would be the time of all steps before it.
- **The time item only with the time-dependent solid bodies:** the materials of files are only known when the script runs; setting the time increment of a solid body with a material that is not time-dependent does nothing.
