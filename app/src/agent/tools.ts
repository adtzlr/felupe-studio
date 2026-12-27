// The tools of the agent bridge in the app (#258, ADR 0015): the answers of the open
// model to the tool calls of an agent, with the names and answers of the MCP server
// of project folders (`felupe_studio.mcp`). A change is an undo step of the open
// model and answers with the issues of the app; an error is an Error whose message
// the agent gets.
import type { Command, MaterialAdd, MeasurementImport } from "../core/commands";
import {
  curvesMaterial,
  hasCurves,
  type Loading,
  stretchRanges,
} from "../core/materialcurves";
import { defaultFitted, fitParameters, withValues } from "../core/materialfit";
import {
  measuredPoints,
  measurementRun,
  measurementsOf,
} from "../core/measurements";
import type { JobRun, JobRunner } from "../core/jobs";
import {
  isScript,
  materialRun,
  type MeshFiles,
  withParameters,
} from "../core/meshfiles";
import { parameterValues } from "../core/resolve";
import { hasTable, tableRun } from "../core/tables";
import {
  type ResultView,
  substepsOf,
  TENSOR_COMPONENTS,
} from "../core/results";
import type { Sample } from "../core/samples";
import type { Edit, ModelStore } from "../core/store";
import { type Issue, nameProblem } from "../core/validate";
import type { RuntimeClient } from "../worker/client";
import { safeName } from "../worker/files";
import type { Quantity, ValuesMethod } from "../worker/protocol";
import type { Handler, Progress } from "./connection";

export type Workspace = "model" | "results";

/** What the tools need of the app. */
export interface AgentHost {
  store: ModelStore;
  files: MeshFiles;
  client?: RuntimeClient;
  jobs?: JobRunner;
  /** The notes of the app, e.g. of symmetry planes and mesh files. */
  notes(): readonly Pick<Issue, "name" | "message">[];
  /** The open model has changes that are not saved. */
  modified(): boolean;
  /** The samples of the app (#350), once they are loaded. */
  samples(): Promise<readonly Sample[]>;
  openSample(sample: Sample): Promise<void>;
  /** Why the model cannot be solved now, if it cannot. */
  solveBlocker(): string | undefined;
  /**
   * Solve the model like the button Solve, with the live results of the app: all
   * jobs, or a job with the jobs that it starts from (#574).
   */
  solve(job?: string): Promise<void>;
  selection(): { selected: string[]; workspace: Workspace; view?: ResultView };
  select(name: string | undefined): void;
  /** Show the model or the results of a job: what it shows, or why not. */
  show(
    workspace: Workspace,
    view?: Partial<Pick<ResultView, "job" | "substep" | "quantity">>,
  ): string | { workspace: Workspace; view?: ResultView };
  /** A picture of the view (PNG). */
  picture(): Promise<Blob | undefined>;
  /**
   * Ask the user to run a Python script of the agent, of a mesh or of a material
   * (Show, Run, Reject).
   */
  trustScript(name: string, content: string): Promise<boolean>;
}

const QUANTITIES: readonly Quantity[] = [
  "displacement",
  "displacement_x",
  "displacement_y",
  "displacement_z",
  "strain_max",
  "strain_mid",
  "strain_min",
  "stress_max",
  "stress_mid",
  "stress_min",
  "stress_mises",
  ...TENSOR_COMPONENTS.flatMap((c) => [`strain_${c}`, `stress_${c}`] as const),
  "plastic_strain",
  "mullins_energy",
  "contact_status",
  "contact_pressure",
];
const METHODS: readonly ValuesMethod[] = [
  "cells",
  "mean",
  "project",
  "topoints",
];

const string = (args: Record<string, unknown>, key: string): string => {
  const value = args[key];
  if (typeof value !== "string" || !value)
    throw new Error(`'${key}' is a string.`);
  return value;
};

const optional = <T>(args: Record<string, unknown>, key: string) =>
  args[key] === undefined || args[key] === null ? undefined : (args[key] as T);

/**
 * The message of a ValueError of Python without its traceback, like a ToolError
 * of the MCP server, e.g. that no parameter is fitted.
 */
export function valueError(message: string): string {
  const last = message.trim().split("\n").at(-1) ?? message;
  return last.startsWith("ValueError: ")
    ? last.slice("ValueError: ".length)
    : message;
}

/** A blob as base64, e.g. a picture for the agent. */
async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The answers of the open model to the tools of an agent. */
// eslint-disable-next-line max-lines-per-function -- the tools are its nested handlers, each of them small (#313)
export function agentTools(host: AgentHost): Handler {
  const { store, files } = host;

  /** The errors and notes of the model, like `issues()` of the MCP server. */
  const issues = () => ({
    errors: store.issues.map((i) => i.message),
    notes: host.notes().map((i) => i.message),
  });

  const find = (name: string): Command => {
    const command = store.get(name);
    if (!command) throw new Error(`No command named '${name}'.`);
    return command;
  };

  /** The schema check of one command, like the command line and the MCP server. */
  const checked = async (command: unknown, verb: string): Promise<Command> => {
    if (
      !command ||
      typeof command !== "object" ||
      Array.isArray(command) ||
      !("command" in command) ||
      typeof (command as { name?: unknown }).name !== "string"
    )
      throw new Error("A command is an object with 'command' and 'name'.");
    const { commandErrors } = await import("../core/project");
    const errors = commandErrors(command as Command);
    if (errors.length) throw new Error(`Not ${verb}: ${errors.join(" ")}`);
    return command as Command;
  };

  const document = async () => {
    const { serialize } = await import("../core/project");
    return serialize(store.document);
  };

  const needClient = () => {
    if (!host.client) throw new Error("Python is not loaded.");
    return host.client;
  };

  /** A hyperelastic material of the model with curves, like the MCP server. */
  const material = (name: string): MaterialAdd => {
    const command = find(name);
    if (command.command !== "material.add")
      throw new Error(`'${name}' is not a material.add.`);
    if (!hasCurves(command))
      throw new Error(
        `'${name}' has no force-stretch curves: only a hyperelastic, ` +
          "viscoelastic or inelastic model of the registry has them.",
      );
    return command;
  };

  /** The material with the values of its expressions (#242). */
  const resolvedMaterial = (name: string) => {
    const resolved = curvesMaterial(name, store.commands);
    if (!resolved)
      throw new Error(
        `An expression of '${name}' has a problem: ${store.issues
          .filter((i) => i.name === name)
          .map((i) => i.message)
          .join(" ")}`.trim(),
      );
    return resolved as unknown as Record<string, unknown>;
  };

  /** The measurements of names, by default all of the model, with their files. */
  const measurementsNamed = (names?: readonly string[]) =>
    (names ?? measurementsOf(store.commands).map((m) => m.name)).map((name) => {
      const command = find(name);
      if (command.command !== "measurement.import")
        throw new Error(`'${name}' is not a measurement.import.`);
      const status = files.get(command.file)?.status;
      if (!status)
        throw new Error(
          `No file '${command.file}' of the measurement '${name}' in the files ` +
            "of the model.",
        );
      if (status.state !== "data")
        throw new Error(`'${command.file}' is not a CSV file.`);
      return command;
    });

  /** Read the CSV file of a measurement with its command (ADR 0029). */
  const readMeasurement = (measurement: MeasurementImport) => {
    const run = measurementRun(measurement, store.commands);
    return files.inspectMeasurement(run.key, measurement.file, run.measurement);
  };

  /** True if a parameter of a material is given by an expression. */
  const isExpression = (command: MaterialAdd, key: string) =>
    !!fitParameters(command).find((p) => p.key === key)?.expression;

  /** The jobs of a finished run: all jobs, or a job with its starts (#574). */
  const solved = (run: Extract<JobRun, { state: "finished" }>) => {
    const jobs = run.progress.jobs.length
      ? run.progress.jobs
      : Object.keys(run.results);
    // the jobs that did not run, as the chosen job starts from their kept end
    // states (#576)
    const kept = run.progress.kept.length ? { kept: run.progress.kept } : {};
    const results = Object.fromEntries(
      jobs.map((name) => {
        const result = run.results[name];
        return [
          name,
          {
            substeps: result.substeps,
            time: result.time,
            ...(result.x ? { curve: { x: result.x, y: result.y } } : {}),
            ...(result.points ? { points: result.points } : {}),
          },
        ];
      }),
    );
    return { ...results, ...kept };
  };

  const tools: Record<
    string,
    (args: Record<string, unknown>, progress: Progress) => Promise<unknown>
  > = {
    samples: async () =>
      (await host.samples()).map(({ id, title, description, topics }) => ({
        id,
        title,
        description,
        topics,
      })),

    open_sample: async (args) => {
      const id = string(args, "sample");
      const samples = await host.samples();
      const sample = samples.find((s) => s.id === id);
      if (!sample)
        throw new Error(
          `Unknown sample '${id}': ${samples.map((s) => s.id).join(", ")}.`,
        );
      if (host.modified())
        throw new Error(
          "The open model has unsaved changes: ask the user to save or discard them first.",
        );
      await host.openSample(sample);
      return { opened: id, commands: store.commands.length, ...issues() };
    },

    list_commands: async () => ({ commands: store.commands, ...issues() }),

    add_command: async (args) => {
      const command = await checked(args.command, "added");
      const problem = nameProblem(command.name);
      if (problem) throw new Error(`Not added: ${problem}`);
      if (store.get(command.name))
        throw new Error(
          `Not added: there is already an object '${command.name}'.`,
        );
      const before = optional<string>(args, "before");
      const index = before
        ? store.commands.indexOf(find(before))
        : store.commands.length;
      store.apply({ type: "add", command, index });
      return {
        added: command.name,
        index: store.commands.findIndex((c) => c.name === command.name),
        ...issues(),
      };
    },

    update_command: async (args) => {
      const name = string(args, "name");
      const changes = args.changes;
      if (!changes || typeof changes !== "object" || Array.isArray(changes))
        throw new Error("'changes' is an object of properties.");
      const merged = Object.fromEntries(
        Object.entries({ ...find(name), ...changes }).filter(
          ([, value]) => value !== null,
        ),
      );
      const command = await checked(merged, "changed");
      if (command.name !== name) {
        const problem = nameProblem(command.name);
        if (problem) throw new Error(`Not changed: ${problem}`);
        if (store.get(command.name))
          throw new Error(
            `Not changed: there is already an object '${command.name}'.`,
          );
      }
      // a new name renames the references to it, like in the properties
      store.update(name, command);
      return {
        updated: command.name,
        index: store.commands.findIndex((c) => c.name === command.name),
        ...issues(),
      };
    },

    delete_command: async (args) => {
      const name = string(args, "name");
      find(name);
      const users = store.dependents(name);
      if (users.length)
        throw new Error(
          `'${name}' is used by ${users.join(", ")}: change or delete them first.`,
        );
      store.apply({ type: "remove", name });
      return { deleted: name, ...issues() };
    },

    parameters: async () => {
      // a derived parameter (ADR 0021): its expression and its computed value
      const values = parameterValues(store.commands);
      return {
        parameters: store.commands
          .filter((c) => c.command === "parameter.add")
          .map((c) => ({
            ...Object.fromEntries(
              Object.entries(c).filter(([key]) => key !== "command"),
            ),
            ...(typeof c.value === "string" && c.name in values
              ? { computed: values[c.name] }
              : {}),
          })),
      };
    },

    set_parameters: async (args) => {
      const values = args.values;
      if (!values || typeof values !== "object" || Array.isArray(values))
        throw new Error("'values' is an object of names and numbers.");
      const edits: Edit[] = Object.entries(values).map(([name, value]) => {
        const parameter = store.get(name);
        if (parameter?.command !== "parameter.add")
          throw new Error(`No parameter named '${name}'.`);
        // a derived parameter is computed from others (ADR 0021)
        if (typeof parameter.value === "string")
          throw new Error(
            `'${name}' is derived from other parameters: change them, or its expression.`,
          );
        if (typeof value !== "number" || !Number.isFinite(value))
          throw new Error(`The value of '${name}' is a number.`);
        return { type: "update", name, command: { ...parameter, value } };
      });
      // one undo step, like the dialog of the parameters
      if (edits.length) store.apply(edits);
      return { changed: Object.keys(values), ...issues() };
    },

    write_file: async (args) => {
      const name = safeName(string(args, "name"));
      const content = args.content;
      if (typeof content !== "string") throw new Error("'content' is text.");
      // a script of a mesh or a material runs on this computer: after the user
      // agrees
      if (isScript(name) && !(await host.trustScript(name, content)))
        throw new Error(
          `The user did not accept the Python script '${name}'; it does not run.`,
        );
      const data = new TextEncoder().encode(content);
      await files.add(name, data);
      return { written: name, bytes: data.length };
    },

    // the file of a material of the model run once, like inspect_material of the
    // MCP server (#423, #424): with the parameters of the model, changed by
    // `parameters`
    inspect_material: async (args) => {
      const name = string(args, "material");
      const scripted = store.commands.filter(
        (c) => c.command === "material.script",
      );
      const material = scripted.find((c) => c.name === name);
      if (!material)
        throw new Error(
          `No user-defined material '${name}' (material.script). User-defined ` +
            `materials: ${scripted.map((c) => c.name).join(", ") || "none"}.`,
        );
      const { file } = material;
      const loaded = files.get(file)?.status;
      if (!loaded)
        throw new Error(`No file '${file}' in the files of the model.`);
      if (loaded.state === "error")
        throw new Error(`${file}: ${loaded.message}`);
      if (loaded.state !== "script")
        throw new Error(`'${file}' is not a Python script.`);
      const changed =
        optional<Record<string, number>>(args, "parameters") ?? {};
      const run = materialRun(
        material,
        withParameters(store.commands, changed),
      );
      const state = await files.inspectMaterial(
        run.key,
        file,
        run.parameters,
        run.material,
      );
      if (state.state === "ready") return state.info;
      if (state.state === "error")
        return {
          file,
          error: state.message,
          ...(state.traceback ? { traceback: state.traceback } : {}),
          ...(state.functions ? { functions: state.functions } : {}),
        };
      throw new Error(`The script '${file}' did not run.`);
    },

    // the force-stretch curves of a hyperelastic material (#644), over the
    // stretches of the measurements of the model, like the chart (#650)
    material_curves: async (args) => {
      const name = string(args, "material");
      material(name);
      const resolved = resolvedMaterial(name);
      const ranges = stretchRanges(measuredPoints(store.commands, files));
      // a time-dependent material in the cycles of its loading (#683)
      const keys = ["rate", "amplitude", "minimum", "maximum"] as const;
      const given = keys.filter((k) => optional(args, k) !== undefined);
      const loading = given.length
        ? Object.fromEntries(given.map((k) => [k, args[k]]))
        : undefined;
      return needClient()
        .materialCurves(resolved, {
          ranges,
          loading: loading as Partial<Loading> | undefined,
        })
        .catch((error: Error) => {
          throw new Error(valueError(error.message));
        });
    },

    // the CSV file of a measurement read with its command (ADR 0029, #650)
    inspect_measurement: async (args) => {
      const [measurement] = measurementsNamed([string(args, "measurement")]);
      const state = await readMeasurement(measurement);
      if (state.state === "ready") return state.info;
      if (state.state === "error")
        return state.info ?? { file: measurement.file, error: state.message };
      throw new Error(`The file '${measurement.file}' was not read.`);
    },

    // the table of the ramp of a step read with the step, the read of its card
    // (#684, #693)
    inspect_table: async (args) => {
      const name = string(args, "step");
      const step = find(name);
      if (!hasTable(step))
        throw new Error(`'${name}' is not a step with a table.`);
      const { file } = step.ramp.table;
      const status = files.get(file)?.status;
      if (!status)
        throw new Error(
          `No file '${file}' of the step '${name}' in the files of the model.`,
        );
      if (status.state !== "data")
        throw new Error(`'${file}' is not a CSV file.`);
      const run = tableRun(step, store.commands);
      const state = await files.inspectTable(run.key, file, run.step);
      if (state.state === "ready") return state.info;
      if (state.state === "error")
        return state.info ?? { file, error: state.message };
      throw new Error(`The file '${file}' was not read.`);
    },

    // the fit of the parameters of a material on measurements (#646, #650)
    fit_material: async (args) => {
      const name = string(args, "material");
      const command = material(name);
      const resolved = resolvedMaterial(name);
      const chosen = measurementsNamed(
        optional<string[]>(args, "measurements"),
      );
      const fitted =
        optional<string[]>(args, "fitted") ?? defaultFitted(command);
      const apply = optional<boolean>(args, "apply") ?? false;
      const given = fitted.filter((key) => isExpression(command, key));
      if (apply && given.length)
        throw new Error(
          `Not applied: ${given.join(", ")} of '${name}' is given by an ` +
            "expression; fit without it, or set its parameter.",
        );
      const measurements = chosen.map(
        (m) => measurementRun(m, store.commands).measurement,
      );
      const result = await needClient()
        .fitMaterial(
          resolved,
          measurements,
          fitted,
          optional<boolean>(args, "relative") ?? false,
        )
        .catch((error: Error) => {
          throw new Error(valueError(error.message));
        });
      if (!apply) return { ...result, applied: false };
      // one undo step of the open model, like Apply of its properties
      store.update(name, withValues(command, result.values));
      return { ...result, applied: true, updated: name, ...issues() };
    },

    check: async () => {
      const report = await needClient().check(await document());
      store.setReport(report);
      return report;
    },

    script: async () => needClient().script(await document()),

    solve: async (args, progress) => {
      const jobs = host.jobs;
      if (!jobs) throw new Error("Python is not loaded.");
      const blocker = host.solveBlocker();
      if (blocker) throw new Error(`Not solved: ${blocker}`);
      const job = optional<string>(args, "job");
      if (job && store.get(job)?.command !== "job.add")
        throw new Error(`No job named '${job}'.`);
      // the converged substeps of all jobs, as the progress of the call
      let reported = -1;
      const unsubscribe = jobs.subscribe(() => {
        const run = jobs.run;
        if (run.state !== "running") return;
        const { plan, jobs: names, job: current, done } = run.progress;
        if (!current || !done) return;
        const totals = names.map((n) =>
          (plan[n] ?? []).reduce((a, b) => a + b, 0),
        );
        const index = names.indexOf(current);
        const before = totals.slice(0, index).reduce((a, b) => a + b, 0);
        const total = totals.reduce((a, b) => a + b, 0);
        if (before + done !== reported && total) {
          reported = before + done;
          progress(
            reported,
            total,
            `${current}: ${done} of ${totals[index]} substeps`,
          );
        }
      });
      try {
        await host.solve(job);
      } finally {
        unsubscribe();
      }
      const run = jobs.run;
      if (run.state === "finished") return solved(run);
      if (run.state === "failed") throw new Error(run.message);
      if (run.state === "cancelled")
        throw new Error("The user cancelled the run.");
      throw new Error("The model was not solved.");
    },

    results: async (args) => {
      const job = string(args, "job");
      const finished = host.jobs?.results;
      if (!finished?.results[job])
        throw new Error(`No results of job '${job}': solve first.`);
      const quantity = (optional<string>(args, "quantity") ??
        "stress_mises") as Quantity;
      if (!QUANTITIES.includes(quantity))
        throw new Error(
          `Unknown quantity '${quantity}': ${QUANTITIES.join(", ")}.`,
        );
      const method = (optional<string>(args, "method") ??
        "cells") as ValuesMethod;
      if (!METHODS.includes(method))
        throw new Error(`Unknown method '${method}': ${METHODS.join(", ")}.`);
      const last = substepsOf(finished, job) - 1;
      const substep = optional<number>(args, "substep") ?? last;
      if (!Number.isInteger(substep) || substep < 0 || substep > last)
        throw new Error(`Job '${job}' has the substeps 0 to ${last}.`);
      const scene = await needClient().resultScene(
        job,
        substep,
        quantity,
        method,
      );
      // the range of all sections; that of chosen sections is the app's (#377)
      const meta = Object.fromEntries(
        Object.entries(scene).filter(
          ([key]) => key !== "surfaces" && key !== "sections",
        ),
      );
      return { job, substep, substeps: last + 1, ...meta };
    },

    selection: async () => host.selection(),

    select: async (args) => {
      const names = args.names;
      if (!Array.isArray(names)) throw new Error("'names' is a list of names.");
      for (const name of names) find(String(name));
      host.select(names.length ? String(names[0]) : undefined);
      const note =
        names.length > 1
          ? { note: `The app selects one object at a time: ${names[0]}.` }
          : {};
      return { ...host.selection(), ...note };
    },

    show: async (args) => {
      const workspace = (optional<string>(args, "view") ??
        "model") as Workspace;
      if (workspace !== "model" && workspace !== "results")
        throw new Error("'view' is 'model' or 'results'.");
      const quantity = optional<Quantity>(args, "quantity");
      if (quantity && !QUANTITIES.includes(quantity))
        throw new Error(
          `Unknown quantity '${quantity}': ${QUANTITIES.join(", ")}.`,
        );
      const shown = host.show(workspace, {
        job: optional<string>(args, "job"),
        substep: optional<number>(args, "substep"),
        quantity,
      });
      if (typeof shown === "string") throw new Error(shown);
      return shown;
    },

    picture: async () => {
      const blob = await host.picture();
      if (!blob) throw new Error("The view shows nothing yet.");
      return { png: await base64(blob) };
    },
  };

  return async (tool, args, progress) => {
    const run = tools[tool];
    if (!run) throw new Error(`Unknown tool '${tool}'.`);
    return run(args, progress);
  };
}
