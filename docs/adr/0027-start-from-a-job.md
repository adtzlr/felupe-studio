# 0027 Start from a job

- Status: Accepted
- Date: 2026-12-03

## Context

The jobs of a model shared one field and one state, and each job started from the end of the job before it. So two load cases from the same preload, e.g. `compression` and `shear` after `assembly`, needed two projects.

Commercial codes call this a *restart from a job*. Its state is more than the displacements: the state variables of the solid bodies, the values of the boundaries, the sticking points of contacts with friction, and the ramped values of loads and constraints.

## Decision

- **`start` of `job.add`** names an earlier job, whose end state the job takes. Without it, the job starts from the undeformed model, as in commercial codes. So the jobs are a tree, not a chain.
- **The schema version is raised to 4.** The migration gives every job the job before it as its start, so an older project runs as before.
- **The state is a deep copy of the objects of the script:** the fields, the solid bodies, the boundaries, the contacts, the steps and the jobs, in one call, so the references between them stay consistent. The meshes and the regions are shared, since a job does not change them.
- **A state is kept only if it is needed,** by a later job other than the next one. The script and the runner have the same plan.

## Consequences

- A new kind of item is part of the state without a rule of its own, as long as it can be copied.
- A kept state costs the memory of the fields, the results of the solid bodies and the assembled matrices.
- The curve of a job starts at the end of its start. It does not show the curve before it.
- A project with schema version 4 does not open in an earlier version of the app.

## Alternatives

- **The job before as the default of a missing `start`:** no migration, but a special value for the common case of a fresh start.
- **Running the jobs of a start again for every branch:** no copies, but the jobs are solved more than once.
- **A state of chosen arrays:** less memory, but every kind of item needs a rule, and a missing one would give wrong results silently.

## Amendments

- 2026-12-04: The runner also keeps the states between the runs of a model, by a key of everything that the job depends on. So *Solve this job* does not solve an unchanged start again.
