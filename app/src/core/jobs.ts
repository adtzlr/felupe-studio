// Running the jobs of the model in the Python worker (#27): the progress of a run
// from the events of `felupe_studio.runner`, cancelling by restarting the worker, and
// the results of the last finished run (for the Results workspace), or of a file
// imported instead (#414).
import type {
  JobEvent,
  JobResult,
  PointCurve,
  LiveSettings,
  Quantity,
  ResultFile,
  ResultScene,
} from "../worker/protocol";
import type { Command } from "./resolved";

/** The progress of a run, from the events of the runner. */
export interface JobProgress {
  /** The jobs of the run, in the order of evaluation. */
  jobs: string[];
  /** The substeps of every step, by job. */
  plan: Record<string, number[]>;
  /** The running job (or the last one). */
  job?: string;
  /** Step (counted from 1) and substep in the step (from 0, #656) of the running job. */
  step: number;
  steps: number;
  substep: number;
  substeps: number;
  /** Converged substeps of the running job, and all of its substeps. */
  done: number;
  total: number;
  /** Newton iteration of the running substep, with the norm of the residuals. */
  iteration: number;
  fnorm: number | null;
  /** Failed attempts of substeps (retried with a cutback, if enabled). */
  failed: string[];
  /**
   * The running substep while a cutback recovers it (#647): the load factor that
   * its increments reached, the attempted increment and its cutbacks.
   */
  recovering?: Recovering;
  /**
   * The warnings of the run, e.g. of felupe-contact that no contact will be
   * detected (#462), also of the script before the start of the jobs.
   */
  warnings: string[];
  /** Times of the finished jobs, in seconds. */
  times: Record<string, number>;
  /**
   * The jobs that did not run, as the chosen job starts from their end states kept
   * from a run before (#576).
   */
  kept: string[];
}

/** The progress of a substep that a cutback recovers (#647). */
export type Recovering = Omit<
  Extract<JobEvent, { event: "increment" }>,
  "event" | "step" | "substep"
>;

export const startProgress = (): JobProgress => ({
  jobs: [],
  plan: {},
  step: 0,
  steps: 0,
  substep: 0,
  substeps: 0,
  done: 0,
  total: 0,
  iteration: 0,
  fnorm: null,
  failed: [],
  warnings: [],
  times: {},
  kept: [],
});

/** The progress after an event of the runner. */
export function advance(progress: JobProgress, event: JobEvent): JobProgress {
  switch (event.event) {
    case "start":
      return {
        ...startProgress(),
        // the warnings of the script, before the start of the jobs (#462)
        warnings: progress.warnings,
        jobs: event.jobs,
        plan: event.substeps,
        kept: event.kept ?? [],
      };
    case "substep": {
      const substeps = progress.plan[event.job] ?? [event.substeps];
      const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
      return {
        ...progress,
        job: event.job,
        step: event.step + 1,
        steps: event.steps,
        substep: event.substep,
        substeps: event.substeps,
        // the substeps of the steps before and of this step have converged
        done: sum(substeps.slice(0, event.step)) + event.substep,
        total: sum(substeps),
        iteration: 0,
        fnorm: null,
        recovering: undefined,
      };
    }
    case "increment": {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { event: _, step, substep, ...recovering } = event;
      return { ...progress, recovering };
    }
    case "iteration":
      return { ...progress, iteration: event.iteration, fnorm: event.fnorm };
    case "failed":
      return {
        ...progress,
        recovering: undefined,
        failed: [
          ...progress.failed,
          `Step ${event.step + 1}, substep ${event.substep}: ${event.message}`,
        ],
      };
    case "warning":
      return { ...progress, warnings: [...progress.warnings, event.message] };
    case "converged":
      return {
        ...progress,
        done: Math.min(progress.done + 1, progress.total),
        recovering: undefined,
      };
    case "finished":
      return {
        ...progress,
        times: { ...progress.times, [event.job]: event.time },
      };
    case "live":
      return progress;
  }
}

/** The live results of a job of a running run (#207). */
export interface LiveJob {
  /** The last converged substep, counted from 0 over all steps (#656). */
  substep: number;
  /** The points of the curve of a characteristic curve, one per substep. */
  x: (number | null)[][];
  y: (number | null)[][];
  /** The curves of the control points so far (#472), by their names. */
  points: Record<string, PointCurve>;
  /** The last scene of the current fields, and its substep. */
  scene?: ResultScene;
  sceneSubstep?: number;
}

/** The live results of a run (#207): the quantity of its scenes and the jobs. */
export interface Live {
  /** The quantity of the scenes; none without scenes (e.g. turned off). */
  quantity?: Quantity;
  jobs: Record<string, LiveJob>;
}

/** The curves of the control points with the points of a live event (#472). */
function advancePoints(
  curves: Record<string, PointCurve>,
  points: NonNullable<Extract<JobEvent, { event: "live" }>["points"]>,
): Record<string, PointCurve> {
  return Object.fromEntries(
    Object.entries(points).map(([name, point]) => {
      const before = curves[name] ?? { x: [], y: [] };
      return [
        name,
        {
          x: [...before.x, point.x],
          y: [...before.y, point.y],
          ...(point.rotation ? { rotation: true } : {}),
          ...(point.body ? { body: true } : {}),
        },
      ];
    }),
  );
}

/** The live results after an event of the runner. */
export function advanceLive(live: Live, event: JobEvent): Live {
  if (event.event !== "live") return live;
  const job = live.jobs[event.job] ?? { substep: 0, x: [], y: [], points: {} };
  return {
    ...live,
    jobs: {
      ...live.jobs,
      [event.job]: {
        ...job,
        substep: event.substep,
        ...(event.x && event.y
          ? { x: [...job.x, event.x], y: [...job.y, event.y] }
          : {}),
        ...(event.points
          ? { points: advancePoints(job.points, event.points) }
          : {}),
        ...(event.scene
          ? { scene: event.scene, sceneSubstep: event.substep }
          : {}),
      },
    },
  };
}

/**
 * The fraction of the converged substeps of all jobs of a run (0 … 1), with the
 * load factor that a cutback reached in the running substep (#647).
 */
export function fraction(progress: JobProgress, reached = false): number {
  const jobs = progress.jobs.length;
  if (!jobs) return 0;
  const finished = Object.keys(progress.times).length;
  const recovered = reached ? (progress.recovering?.load_factor ?? 0) : 0;
  const running =
    progress.job && !(progress.job in progress.times) && progress.total
      ? Math.min(progress.done + recovered, progress.total) / progress.total
      : 0;
  return Math.min((finished + running) / jobs, 1);
}

export type JobRun =
  | { state: "idle" }
  | {
      state: "running";
      progress: JobProgress;
      /** The command list of the run. */
      commands: readonly Command[];
      /** The live results of the jobs (#207). */
      live: Live;
      /** The chosen job of the run, without it all jobs run (#574). */
      chosen?: string;
    }
  | {
      state: "finished";
      progress: JobProgress;
      results: Record<string, JobResult>;
      /** The command list of the run: the results belong to this model. */
      commands: readonly Command[];
      /**
       * The file of imported results (#414), instead of a run: without commands,
       * the file says what the results have of their model.
       */
      imported?: ResultFile;
    }
  | {
      state: "failed";
      progress: JobProgress;
      message: string;
      commands: readonly Command[];
      /** The live results up to the failure (#207). */
      live: Live;
    }
  | {
      state: "cancelled";
      progress: JobProgress;
      commands: readonly Command[];
      live: Live;
    };

/**
 * The exception of a Python traceback: its last line, without the module of the
 * exception class (e.g. "NewtonConvergenceError: …").
 */
export function exceptionOf(message: string): string {
  const lines = message.trim().split("\n");
  return lines[lines.length - 1].trim().replace(/^(?:\w+\.)+(\w+:)/, "$1");
}

/**
 * The jobs that run for a job (#574): the job with the jobs that it starts from (its
 * chain of starts, #572), in the order of their creation.
 */
export function withStarts(
  commands: readonly Command[],
  job: string,
): string[] {
  const jobs = commands.filter((c) => c.command === "job.add");
  const needed = new Set<string>();
  let name: string | undefined = job;
  while (name !== undefined && !needed.has(name)) {
    needed.add(name);
    const command = jobs.find((c) => c.name === name);
    name = command?.command === "job.add" ? command.start : undefined;
  }
  return jobs.filter((c) => needed.has(c.name)).map((c) => c.name);
}

/**
 * The jobs that run for a job (#574) when the runtime kept the end states of some
 * jobs from a run before (#576, `kept_starts()` of the runner): a job that the job
 * starts from does not run if its end state is kept, nor do the jobs before it. The
 * kept start, if any, is the state that the first of the jobs starts from.
 */
export function runsOf(
  commands: readonly Command[],
  job: string,
  kept: ReadonlySet<string> = new Set(),
): { runs: string[]; kept?: string } {
  const jobs = commands.filter((c) => c.command === "job.add");
  const needed = new Set<string>();
  let from: string | undefined;
  let name: string | undefined = job;
  while (name !== undefined && !needed.has(name)) {
    needed.add(name);
    const command = jobs.find((c) => c.name === name);
    name = command?.command === "job.add" ? command.start : undefined;
    if (name !== undefined && !needed.has(name) && kept.has(name)) {
      from = name;
      break;
    }
  }
  const runs = jobs.filter((c) => needed.has(c.name)).map((c) => c.name);
  return from === undefined ? { runs } : { runs, kept: from };
}

/** The reason why the jobs of the model cannot be run, if any. */
export function solveBlocker({
  commands,
  issues,
  notes,
  runtime,
}: {
  /** The commands as written or with the values of their expressions. */
  commands: readonly { command: string }[];
  issues: number;
  /** Messages about the files of meshes and materials, by object name. */
  notes: number;
  runtime: "loading" | "ready" | "error";
}): string | undefined {
  if (!commands.some((c) => c.command === "job.add"))
    return "Add a job first (Steps & Job).";
  if (issues) return "Resolve the model issues first.";
  if (notes) return "Load the model files first and resolve their errors.";
  if (runtime === "loading") return "Python is still loading.";
  if (runtime === "error") return "Python could not be loaded.";
  return undefined;
}

/**
 * The runner interface of the worker client (see worker/client.ts); a cancelled run
 * rejects with an error named "CancelledError".
 */
export interface JobClient {
  run(
    document: string,
    onEvent: (event: JobEvent) => void,
    live?: LiveSettings,
    jobs?: string[],
  ): Promise<Record<string, JobResult>>;
  /**
   * Read the results of a file, which replace those of the last run (#414), with
   * the files of its data by their names (#659).
   */
  importResults(
    name: string,
    data: ArrayBuffer,
    files?: Record<string, ArrayBuffer>,
  ): Promise<ResultFile>;
  /** The jobs whose end states the runtime kept from a run before (#576). */
  kept?(document: string): Promise<string[]>;
  restart(): void;
}

/** The results of a file (#414) as a finished run of its job, without commands. */
const importedRun = (
  file: ResultFile,
): Extract<JobRun, { state: "finished" }> => ({
  state: "finished",
  progress: { ...startProgress(), jobs: [file.job] },
  results: { [file.job]: { substeps: file.substeps, time: 0 } },
  commands: [],
  imported: file,
});

/** Runs the jobs of the model, one run at a time. */
export class JobRunner {
  private current: JobRun = { state: "idle" };
  private listeners = new Set<() => void>();
  /**
   * The last finished run, or the results of a file (#414); a new run replaces its
   * results in Python.
   */
  private last?: Extract<JobRun, { state: "finished" }>;
  private count = 0;

  constructor(private client: JobClient) {}

  /**
   * The jobs of a command list (JSON text) whose end states the runtime kept from
   * a run before (#576), none if it cannot tell, e.g. after a restart.
   */
  async kept(document: string): Promise<string[]> {
    if (!this.client.kept) return [];
    try {
      return await this.client.kept(document);
    } catch {
      return [];
    }
  }

  get run(): JobRun {
    return this.current;
  }

  /** The results of the last finished run, with its command list. */
  get results(): Extract<JobRun, { state: "finished" }> | undefined {
    return this.last;
  }

  /** The number of started runs, e.g. to tell the results of runs apart. */
  get generation(): number {
    return this.count;
  }

  get running(): boolean {
    return this.current.state === "running";
  }

  /**
   * Run the jobs of a command list (with its JSON text), with live scenes of a
   * quantity (#207); without live settings, the live results have the points of
   * the curves only. With a job, only it runs, with the jobs that it starts from
   * (#574).
   */
  async solve(
    commands: readonly Command[],
    document: string,
    settings?: LiveSettings,
    job?: string,
  ): Promise<void> {
    if (this.running) return;
    this.count++;
    // the results of Python are replaced by this run
    this.last = undefined;
    let progress = startProgress();
    let live: Live = { quantity: settings?.quantity, jobs: {} };
    const chosen = job === undefined ? {} : { chosen: job };
    this.set({ state: "running", progress, commands, live, ...chosen });
    try {
      const results = await this.client.run(
        document,
        (event) => {
          if (this.current.state !== "running") return;
          if (event.event === "live") live = advanceLive(live, event);
          else progress = advance(progress, event);
          this.set({ state: "running", progress, commands, live, ...chosen });
        },
        settings,
        job === undefined ? undefined : [job],
      );
      this.last = { state: "finished", progress, results, commands };
      this.set(this.last);
    } catch (error) {
      this.set(
        error instanceof Error && error.name === "CancelledError"
          ? { state: "cancelled", progress, commands, live }
          : {
              state: "failed",
              progress,
              message: error instanceof Error ? error.message : String(error),
              commands,
              live,
            },
      );
    }
  }

  /**
   * Show the results of a job of an XDMF file exported before (#414) instead of
   * those of the last run, which they replace in Python: as a new generation of
   * results, without the state of a run. Rejects with the exception of Python, e.g.
   * of a file of other content; the results stay then. Not while the jobs run. The
   * files of its data by their names, e.g. of HDF5 (#659).
   */
  async importResults(
    name: string,
    data: ArrayBuffer,
    files: Record<string, ArrayBuffer> = {},
  ): Promise<void> {
    if (this.running) throw new Error("Wait until the jobs have finished.");
    const file = await this.client
      .importResults(name, data, files)
      .catch((error: Error) => {
        throw new Error(exceptionOf(error.message));
      });
    // a run that started meanwhile replaced them in Python
    if (this.running) return;
    this.count++;
    this.last = importedRun(file);
    this.set({ state: "idle" });
  }

  /** Stop a running job; Python is loaded again. */
  cancel(): void {
    if (this.running) this.client.restart();
  }

  /** Forget the results, e.g. for a new project; a running job is cancelled. */
  forget(): void {
    this.cancel();
    this.last = undefined;
    this.set({ state: "idle" });
  }

  /** Hide the state of a run that is over. */
  dismiss(): void {
    if (!this.running) this.set({ state: "idle" });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(run: JobRun) {
    this.current = run;
    for (const listener of this.listeners) listener();
  }
}
