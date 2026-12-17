// Main-thread client of the Python runtime: the Pyodide worker, or the local Python
// of `felupe-studio serve` (#240, ADR 0014) over a WebSocket with the same messages.
// Creating it starts loading Pyodide and FElupe right away, so loading overlaps with
// building the model (#40). Python runs jobs synchronously: a running job is
// cancelled by restarting the worker (or the connection, which ends the process of
// the local runtime), which loads Python again and gets the files again.
import { bytecodeCache } from "../brand";
import { pyodideUrl } from "../pyodide";
import type { CheckReport } from "../core/checks";
import {
  type Channel,
  isLocal,
  LocalChannel,
  runtimeUrl,
  takeToken,
} from "./local";
import type {
  BenchmarkResult,
  Cut,
  FromWorker,
  JobEvent,
  JobResult,
  LiveSettings,
  FitResult,
  LoadTimings,
  Loading,
  MaterialCurves,
  MaterialInfo,
  MeasurementInfo,
  TableInfo,
  MeshFormat,
  MeshInfo,
  MeshSource,
  MeshSurface,
  SourceMesh,
  StretchRanges,
  Precision,
  Quantity,
  ResultFile,
  ResultRanges,
  ResultScene,
  ToWorker,
  ValuesMethod,
  Versions,
  Capabilities,
} from "./protocol";

/** A generated script and the line ranges [first, last] (from 1) of its objects. */
export interface ScriptView {
  script: string;
  lines: Record<string, [number, number][]>;
}

export interface Ready {
  versions: Versions;
  timings: LoadTimings;
  /** The linear solvers of the runtime, e.g. PARDISO (#308). */
  capabilities?: Capabilities;
}

type Request = Extract<ToWorker, { id: number }>;
type RequestBody = Request extends infer R
  ? R extends Request
    ? Omit<R, "id">
    : never
  : never;

interface Pending {
  final: FromWorker["type"];
  resolve: (message: FromWorker) => void;
  reject: (error: Error) => void;
  onMessage?: (message: FromWorker) => void;
}

/** A request that was stopped by a restart of the worker. */
export class CancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "CancelledError";
  }
}

const newWorker = () =>
  new Worker(new URL("./pyodide.worker.ts", import.meta.url), {
    type: "module",
  });

export class RuntimeClient {
  /** Resolves when Pyodide and FElupe are loaded (and the files are written). */
  ready!: Promise<Ready>;
  private booted!: Promise<Ready>;
  private worker!: Channel;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  /** The files written into the project directory, written again on a restart. */
  private files = new Map<string, Uint8Array>();
  private listeners = new Set<() => void>();
  private createWorker: () => Channel;

  /**
   * @param worker The worker, or a function that makes one (a new one on a
   *   restart), or a channel to the local runtime.
   * @param local Python runs on this computer (`felupe-studio serve`), not in
   *   Pyodide.
   */
  constructor(
    worker: Channel | (() => Channel) = newWorker,
    private base: string = document.baseURI,
    readonly local = false,
  ) {
    this.createWorker = typeof worker === "function" ? worker : () => worker;
    this.start([]);
  }

  /**
   * Stop the worker (e.g. a running job) and start a new one. Pending requests are
   * rejected with a CancelledError; the written files are written again.
   */
  restart(): void {
    this.worker.terminate();
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const p of pending) p.reject(new CancelledError());
    this.start([...this.files]);
    for (const listener of this.listeners) listener();
  }

  /** Python is gone after it was ready, e.g. the local runtime was stopped. */
  private fail(error: Error): void {
    this.ready = Promise.reject(error);
    this.ready.catch(() => {});
    for (const listener of this.listeners) listener();
  }

  /** Listen to restarts, e.g. to wait for the new `ready`. */
  onRestart(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private start(files: [string, Uint8Array][]): void {
    const worker = this.createWorker();
    this.worker = worker;
    let started = false;
    this.booted = new Promise<Ready>((resolve, reject) => {
      worker.addEventListener("message", (event: MessageEvent<FromWorker>) => {
        if (this.worker !== worker) return;
        const message = event.data;
        if (message.type === "ready") {
          started = true;
          const { versions, timings, capabilities } = message;
          resolve({ versions, timings, capabilities });
        } else if (message.type === "error" && message.id === undefined) {
          // Python could not start, or the connection to the local runtime ended
          const error = new Error(message.message);
          reject(error);
          const pending = [...this.pending.values()];
          this.pending.clear();
          for (const p of pending) p.reject(error);
          if (started) this.fail(error);
        } else {
          this.dispatch(message);
        }
      });
    });
    this.ready = this.booted.then(async (ready) => {
      for (const [name, data] of files) await this.write(name, data);
      return ready;
    });
    // avoid unhandled rejections; callers see the error through `ready`
    this.booted.catch(() => {});
    this.ready.catch(() => {});
    const url = (wheel: string) => new URL(wheel, this.base).href;
    worker.postMessage({
      type: "init",
      pyodideVersion: __PYODIDE_VERSION__,
      indexURL: pyodideUrl(__PYODIDE_VERSION__, this.base),
      wheels: __WHEELS__.map(url),
      lazyWheels: Object.fromEntries(
        Object.entries(__LAZY_WHEELS__).map(([name, w]) => [name, url(w)]),
      ),
      cache: bytecodeCache(),
    } satisfies ToWorker);
  }

  /**
   * Run the benchmark of the spike (#9) for the given mesh sizes, with the linear
   * equation system or the model in single precision (ADR 0016), of the compressible
   * cube or of a way of u-p-J (#420).
   */
  async benchmark(
    sizes: number[],
    onResult: (result: BenchmarkResult) => void,
    onProgress: (message: string) => void = () => {},
    precision: Precision = "double",
    formulation?: string,
  ): Promise<void> {
    const request = {
      type: "benchmark",
      sizes,
      precision,
      ...(formulation ? { formulation } : {}),
    } as const;
    await this.request(request, "done", (message) => {
      if (message.type === "progress") onProgress(message.message);
      if (message.type === "benchmark-result") onResult(message.result);
    });
  }

  /** Write a file into the project directory of Python (a copy of the data is sent). */
  async writeFile(name: string, data: Uint8Array): Promise<void> {
    this.files.set(name, data);
    await this.ready;
    await this.write(name, data);
  }

  /**
   * Run the jobs of a command list (JSON text), with an event for every substep and
   * Newton iteration, and live results with scenes of a quantity (#207); only the
   * chosen jobs with the jobs that they start from, if given (#574). Rejects with
   * the Python traceback, or with a CancelledError.
   */
  async run(
    document: string,
    onEvent: (event: JobEvent) => void,
    live?: LiveSettings,
    jobs?: string[],
  ): Promise<Record<string, JobResult>> {
    const message = await this.request(
      {
        type: "run",
        document,
        ...(live ? { live } : {}),
        ...(jobs ? { jobs } : {}),
      },
      "job-result",
      (message) => {
        if (message.type === "job-progress") onEvent(message.event);
      },
    );
    return (message as Extract<FromWorker, { type: "job-result" }>).results;
  }

  /**
   * The checks of a command list with the mesh data (`felupe_studio.checks`): the
   * cells in no or in two sections, the hanging points of interfaces and the
   * sections of cells that their formulation does not take (#420). Only the local
   * runtime has them (#258).
   */
  async check(document: string): Promise<CheckReport> {
    const message = await this.request({ type: "check", document }, "text");
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as CheckReport;
  }

  /**
   * The jobs of a command list whose end states the runtime kept from a run before
   * (#576): a job that starts from one of them does not run it again.
   */
  async kept(document: string): Promise<string[]> {
    const message = await this.request({ type: "kept", document }, "text");
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as string[];
  }

  /** The FElupe script of a command list (JSON text). */
  async script(document: string): Promise<string> {
    const message = await this.request({ type: "script", document }, "text");
    return (message as Extract<FromWorker, { type: "text" }>).text;
  }

  /** The FElupe script of a command list and the lines of its objects (#130). */
  async scriptView(document: string): Promise<ScriptView> {
    const message = await this.request(
      { type: "script-view", document },
      "text",
    );
    return JSON.parse((message as Extract<FromWorker, { type: "text" }>).text);
  }

  /**
   * The results of a job of the last run as a file: VTU of a substep (the last one
   * by default) or XDMF of all substeps, with the HDF5 file of its data in a ZIP
   * archive, both named `name` (#659).
   */
  async exportResults(
    job: string,
    format: "vtu" | "xdmf" | "csv",
    substep?: number,
    method?: ValuesMethod,
    name?: string,
  ): Promise<Uint8Array> {
    const message = await this.request(
      { type: "export-results", job, format, substep, method, name },
      "bytes",
    );
    return new Uint8Array(
      (message as Extract<FromWorker, { type: "bytes" }>).data,
    );
  }

  /**
   * Read the results of a job of an XDMF file exported before (#414), with the
   * files of its data by their names, e.g. of HDF5 (#659): they replace the results
   * of the last run in Python. The data is transferred, not copied.
   */
  async importResults(
    name: string,
    data: ArrayBuffer,
    files: Record<string, ArrayBuffer> = {},
  ): Promise<ResultFile> {
    const message = await this.request(
      { type: "import-results", name, data, files },
      "text",
      undefined,
      [data, ...Object.values(files)],
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as ResultFile;
  }

  /**
   * A mesh of the project as a file of another format (#230): a mesh file, or the
   * mesh of a script with its parameters (and an item).
   */
  async exportMesh(
    file: string,
    format: MeshFormat,
    options: {
      parameters?: Record<string, number>;
      item?: string;
      cellType?: string;
      scale?: number;
      /** The commands of the tools of a made mesh (ADR 0019). */
      commands?: readonly unknown[];
      /** The meshes of files and scripts that its tools take (#438). */
      sources?: readonly SourceMesh[];
    } = {},
  ): Promise<Uint8Array> {
    const message = await this.request(
      { type: "export-mesh", file, format, ...options },
      "bytes",
    );
    return new Uint8Array(
      (message as Extract<FromWorker, { type: "bytes" }>).data,
    );
  }

  /**
   * The result of a substep of a job of the last run (substeps count from 0), cut
   * by a cut of the view (#395).
   */
  async resultScene(
    job: string,
    substep: number,
    quantity: Quantity,
    method?: ValuesMethod,
    cut?: Cut,
  ): Promise<ResultScene> {
    const message = await this.request(
      {
        type: "result",
        job,
        substep,
        quantity,
        method,
        ...(cut ? { cut } : {}),
      },
      "result-scene",
    );
    return (message as Extract<FromWorker, { type: "result-scene" }>).scene;
  }

  /**
   * The ranges of a quantity of every substep of a job of the last run (`null` for
   * a substep without finite values), for a range over all substeps (#139), also
   * of every section (#377).
   */
  async resultRanges(
    job: string,
    quantity: Quantity,
    method?: ValuesMethod,
  ): Promise<ResultRanges> {
    const message = await this.request(
      { type: "result-ranges", job, quantity, method },
      "text",
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as ResultRanges;
  }

  private async write(name: string, data: Uint8Array): Promise<void> {
    const copy = data.slice().buffer;
    await this.send(
      { type: "write-file", name, data: copy },
      "done",
      undefined,
      [copy],
    );
  }

  /**
   * Inspect a mesh file of the project directory, with the outer surfaces of its
   * solid cells by cell type.
   */
  async inspectMesh(
    name: string,
  ): Promise<{ info: MeshInfo; surfaces: Record<string, MeshSurface> }> {
    const message = await this.request(
      { type: "inspect-mesh", name },
      "mesh-info",
    );
    const { info, surfaces } = message as Extract<
      FromWorker,
      { type: "mesh-info" }
    >;
    return { info, surfaces };
  }

  /** Run a script with parameters and inspect its mesh, or an item (#182). */
  async makeMesh(
    file: string,
    parameters: Record<string, number>,
    item?: string,
  ): Promise<{ info: MeshInfo; surfaces: Record<string, MeshSurface> }> {
    const message = await this.request(
      { type: "make-mesh", file, parameters, ...(item ? { item } : {}) },
      "mesh-info",
    );
    const { info, surfaces } = message as Extract<
      FromWorker,
      { type: "mesh-info" }
    >;
    return { info, surfaces };
  }

  /**
   * Run the script of a material once with parameters (ADR 0025, #423): the type of
   * its `umat` and its state variables, or its error with the traceback.
   */
  async inspectMaterial(
    file: string,
    parameters: Record<string, number>,
    material?: Record<string, unknown>,
  ): Promise<MaterialInfo> {
    const message = await this.request(
      { type: "inspect-material", file, parameters, material },
      "text",
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as MaterialInfo;
  }

  /**
   * The force-stretch curves of a hyperelastic material (#644): the `material.add`
   * command with the values of its expressions.
   */
  async materialCurves(
    material: Record<string, unknown>,
    ranges?: StretchRanges,
    loading?: Partial<Loading>,
  ): Promise<MaterialCurves> {
    const message = await this.request(
      {
        type: "material-curves",
        material,
        ...(ranges ? { ranges } : {}),
        ...(loading ? { loading } : {}),
      },
      "text",
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as MaterialCurves;
  }

  /**
   * Fit the parameters of a material on measurements (#646): the `material.add`
   * and the `measurement.import` commands with the values of their expressions.
   */
  async fitMaterial(
    material: Record<string, unknown>,
    measurements: Record<string, unknown>[],
    fitted: string[],
    relative = false,
  ): Promise<FitResult> {
    const message = await this.request(
      { type: "fit-material", material, measurements, fitted, relative },
      "text",
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as FitResult;
  }

  /**
   * Read the table of the ramp of a step (#684): the `step.add` command with the
   * values of its expressions.
   */
  async inspectTable(step: Record<string, unknown>): Promise<TableInfo> {
    const message = await this.request({ type: "inspect-table", step }, "text");
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as TableInfo;
  }

  /**
   * Read the CSV file of a measurement (ADR 0029): the `measurement.import` command
   * with the values of its expressions.
   */
  async inspectMeasurement(
    measurement: Record<string, unknown>,
  ): Promise<MeasurementInfo> {
    const message = await this.request(
      { type: "inspect-measurement", measurement },
      "text",
    );
    return JSON.parse(
      (message as Extract<FromWorker, { type: "text" }>).text,
    ) as MeasurementInfo;
  }

  /**
   * Make a mesh with the tools of FElupe (ADR 0019) and inspect it: the commands of
   * the tools that make it, with the values of their expressions, and the meshes of
   * files and scripts that they take (#438).
   */
  async generateMesh(
    commands: readonly unknown[],
    name: string,
    sources: readonly SourceMesh[] = [],
  ): Promise<{ info: MeshInfo; surfaces: Record<string, MeshSurface> }> {
    const message = await this.request(
      {
        type: "generate-mesh",
        commands,
        name,
        ...(sources.length ? { sources } : {}),
      },
      "mesh-info",
    );
    const { info, surfaces } = message as Extract<
      FromWorker,
      { type: "mesh-info" }
    >;
    return { info, surfaces };
  }

  /**
   * The outer surfaces of the solid cells of a mesh, cut (#395): of the kept cells of
   * the mesh of a request, without a new read of its file or run of its script.
   */
  async cutMesh(
    source: MeshSource,
    cut: Cut,
  ): Promise<Record<string, MeshSurface>> {
    const message = await this.request({ ...source, cut }, "mesh-info");
    return (message as Extract<FromWorker, { type: "mesh-info" }>).surfaces;
  }

  terminate(): void {
    this.worker.terminate();
  }

  private async request(
    body: RequestBody,
    final: FromWorker["type"],
    onMessage?: (message: FromWorker) => void,
    transfer: Transferable[] = [],
  ): Promise<FromWorker> {
    await this.ready;
    return this.send(body, final, onMessage, transfer);
  }

  /** Send a request once Python is loaded (without waiting for the files). */
  private async send(
    body: RequestBody,
    final: FromWorker["type"],
    onMessage?: (message: FromWorker) => void,
    transfer: Transferable[] = [],
  ): Promise<FromWorker> {
    await this.booted;
    const id = this.nextId++;
    return new Promise<FromWorker>((resolve, reject) => {
      this.pending.set(id, { final, resolve, reject, onMessage });
      this.worker.postMessage({ ...body, id } as Request, transfer);
    });
  }

  private dispatch(message: FromWorker): void {
    if (!("id" in message) || message.id === undefined) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    if (message.type === "error") {
      this.pending.delete(message.id);
      pending.reject(new Error(message.message));
    } else if (message.type === pending.final) {
      this.pending.delete(message.id);
      pending.resolve(message);
    } else {
      pending.onMessage?.(message);
    }
  }
}

/**
 * The client of the runtime of the page: the local Python if the page was served by
 * `felupe-studio serve` (#240), else Pyodide.
 */
export function createClient(): RuntimeClient {
  if (!isLocal()) return new RuntimeClient();
  const url = runtimeUrl(window.location, takeToken() ?? "");
  return new RuntimeClient(() => new LocalChannel(url), document.baseURI, true);
}
