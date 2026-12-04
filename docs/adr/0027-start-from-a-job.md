# 0027 Start from a job

Status: Accepted

## Context

Up to v0.15, the jobs of a model shared one field and one state. *Solve* ran them in the order of their creation, and each job started from the end of the job before it (#564). A job could not start from the undeformed model or from an earlier job other than the one just before it, so two load cases from the same preload, e.g. `compression` and `shear` after `assembly`, needed two projects.

Commercial codes call this a *restart from a job*. Its state is more than the displacements:
- the state variables of the solid bodies, e.g. the plastic strain or the Mullins effect;
- the values of the boundaries and the plugin `BoundarySwitch` (#393), which knows the boundaries of the step evaluated last;
- the contacts with friction, which keep their sticking points;
- the ramped values of loads and constraints.

## Decision

- **`start` of `job.add`** (#572): the name of an earlier job, whose end state the job takes. Without it, the job starts from the undeformed, unloaded model. The jobs are a tree, not a chain. The reference is checked like the others: an existing job, created before; the form offers the jobs but those that start from the edited one, and the store moves a job behind its start (#80).
- **Schema version 4.** A missing `start` means the undeformed model, as in commercial codes. The migration 3 → 4 gives every job but the first the job before it as its start, so an older project runs as before. A project of v0.16 does not open in v0.15.
- **The state is a copy of the objects of the script.** `state_of(namespace)` copies them with `copy.deepcopy`, in one call, so the references between them stay consistent: the field, the solid bodies with their results, the boundaries, the contacts, the steps, the jobs and the plugins. The meshes and the regions are shared through the memo of `deepcopy`, since a job does not change them. `restored(state, exclude=[...])` makes a new copy of a state, which replaces the objects of the script, without the jobs evaluated before, which keep their curves. A spike restored all golden cases bit for bit, also with the Mullins effect, plasticity and frictional contact.
- **The script and the runner have the same plan** (`jobs.starts()`): the jobs in the order of their creation; a job that continues from the state before it (the first job from the undeformed model, a later one from the end of the job before it) needs no copy. A state is kept only if a later job other than the next one starts from it, the undeformed model only if a job after the first one starts from it. The runner drops a state after its last use.
- **Per job, its own results.** The runner records the substeps of every job as before. After a restore, the namespace of the results is that of the last job; its objects have the same structure, so the results of every job are shown with them.

## Consequences

- A chain of jobs, the migrated projects of v0.15 among them, has the same script as before, with a comment per job, e.g. `# job_2 from the end of job_1`.
- A kept state costs the memory of the fields, the results of the solid bodies and the assembled matrices, not that of the meshes and the regions.
- `state_of`, `restored` and `states` are reserved names.
- The curve of a job starts at the end of its start; it does not show the curve of the start before it.

## Alternatives

- **Schema 3 with the job before as the default** of a missing `start`, and a reserved value for the undeformed model. No migration and no new schema version, but a special value for the common case of a fresh start.
- **Running the jobs of a start again** in a new namespace for every branch: no copies, but the start jobs are solved more than once.
- **A state of chosen arrays** (the field values and the state variables): less memory, but every kind of item with a state of its own (contacts with friction, `BoundarySwitch`, constraints) would need a rule, and a missing one would give wrong results silently.
