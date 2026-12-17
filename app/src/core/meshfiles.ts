// Mesh files of the project, kept in the browser. A project file only references
// mesh files by name; their content is loaded here and written into the file system
// of the Python worker, which reads them with meshio (felupe_studio.meshes) and
// triangulates their outer surface for the viewer (felupe_studio.scene). Python
// scripts that make meshes (#182) are kept and written the same way; the meshes
// they make with the parameters of the model are kept by their file, item and
// parameter values. The meshes of the tools (ADR 0019) are kept by their chain and
// the meshes of files and scripts that they take (#438). The scripts of
// user-defined materials (ADR 0025) are kept and written like those of meshes; they
// are run once with the parameters of the model (#423), so their errors are notes
// before a job, and the jobs run them again. A strain energy function of a file
// (#424) is run with the values of its material, and its run gives the functions of
// the file with their arguments, the fields of the material.
import { analysisOf, CELLS_2D, is2d } from "./analysis";
import { cellProblem, formulationOf } from "./formulations";
import type {
  Command,
  MaterialScript,
  MaterialScriptConstitutive as MaterialConstitutive,
  MeshGenerate,
  MeshImport,
  MeshScript,
  StepAdd,
} from "./commands";
import { parameterValues, resolveCommands } from "./resolve";
import { solidOf } from "./meshinfo";
import {
  dimensions,
  inputProblems,
  type MeshDimension,
  tagNames,
} from "./meshtools";
import type {
  Cut,
  MaterialInfo,
  MeasurementInfo,
  MeshInfo,
  MeshSource,
  MeshSurface,
  Orientations,
  Signature,
  SourceMesh,
  TableInfo,
} from "../worker/protocol";
import { safeName } from "../worker/files";
import { projectFileNames } from "./kinds";

export type FileState =
  | { state: "reading" }
  /** A Python script that makes meshes (#182), written into the worker. */
  | { state: "script" }
  /** A CSV file of a measurement (ADR 0029), written into the worker. */
  | { state: "data" }
  | {
      state: "ready";
      info: MeshInfo;
      /** Outer surfaces of the solid cells by cell type, for the viewer. */
      surfaces: Record<string, MeshSurface>;
    }
  | { state: "error"; message: string; traceback?: string };

/**
 * The state of the script of a material (ADR 0025), run once with the parameters
 * of the model (#423): what it made, or its error with the traceback of the script.
 */
export type MaterialState =
  | { state: "reading" }
  | { state: "ready"; info: MaterialInfo }
  | {
      state: "error";
      message: string;
      traceback?: string;
      /** The functions of a file that runs, with an error of its material (#424). */
      functions?: Record<string, Signature>;
    };

/**
 * The state of a measurement (ADR 0029), its CSV file read with its command: the
 * format of the file and its points, or its error, with the format of the file if
 * it was read, e.g. of a column that is not in the file.
 */
export type MeasurementState =
  | { state: "reading" }
  | { state: "ready"; info: MeasurementInfo }
  | {
      state: "error";
      message: string;
      traceback?: string;
      info?: MeasurementInfo;
    };

/**
 * The state of the table of the ramp of a step (#684), its CSV file read with the
 * step: its format and the values of its used columns, or its error, with the
 * format of the file if it was read.
 */
export type TableState =
  | { state: "reading" }
  | { state: "ready"; info: TableInfo }
  | {
      state: "error";
      message: string;
      traceback?: string;
      info?: TableInfo;
    };

export interface MeshFile {
  name: string;
  size: number;
  status: FileState;
}

/** The summary of a mesh file and the outer surfaces of its solid cells. */
export interface Inspection {
  info: MeshInfo;
  surfaces?: Record<string, MeshSurface>;
}

/** Writes a file into the project directory of Python and inspects it. */
export type Inspector = (name: string, data: Uint8Array) => Promise<Inspection>;

/** Writes a file into the project directory of Python, e.g. a script. */
export type Writer = (name: string, data: Uint8Array) => Promise<void>;

/**
 * Runs a script of the project directory with parameters and inspects its mesh, or
 * the item of a dict of meshes (#182).
 */
export type Maker = (
  file: string,
  parameters: Record<string, number>,
  item?: string,
) => Promise<Inspection & { info: { traceback?: string } }>;

/**
 * Runs the script of a material of the project directory once with parameters
 * (ADR 0025, #423).
 */
export type MaterialInspector = (
  file: string,
  parameters: Record<string, number>,
  /** The command of a strain energy function, with its values (#424). */
  material?: Record<string, unknown>,
) => Promise<MaterialInfo>;

/**
 * Reads the CSV file of a measurement of the project directory (ADR 0029): the
 * command with the values of its expressions.
 */
export type MeasurementInspector = (
  measurement: Record<string, unknown>,
) => Promise<MeasurementInfo>;

/**
 * Reads the table of the ramp of a step of the project directory (#684): the step
 * with the values of its expressions.
 */
export type TableInspector = (
  step: Record<string, unknown>,
) => Promise<TableInfo>;

/**
 * Makes a mesh with the tools of FElupe (ADR 0019): the commands of the tools that
 * make it, with the values of their expressions, its name and the meshes of files
 * and scripts that they take (#438).
 */
export type Generator = (
  commands: readonly unknown[],
  name: string,
  sources: readonly SourceMesh[],
) => Promise<Inspection>;

/**
 * Cuts a mesh (#395): the outer surfaces of the kept cells of the mesh of a request,
 * cut by the plane of a cut of the view.
 */
export type Cutter = (
  source: MeshSource,
  cut: Cut,
) => Promise<Record<string, MeshSurface>>;

/**
 * The cut of a drawn mesh (#395): the name of the mesh object, the request that
 * made its mesh and the cut in the coordinates of its file.
 */
export interface MeshCut {
  name: string;
  source: MeshSource;
  cut: Cut;
}

/** The cut surfaces of a mesh (#395): the wanted cut, the one asked for, the latest. */
interface CutEntry {
  wanted: { key: string } & MeshCut;
  /** The key of the cut that is being made. */
  pending?: string;
  /** The latest cut that arrived, or its error. */
  done?: {
    key: string;
    surfaces?: Record<string, MeshSurface>;
    error?: string;
  };
}

/** A mesh object of a file: imported from a file or made by a script. */
export type MeshCommand = MeshImport | MeshScript;

/** A mesh object of the model: of a file, or made by a tool (ADR 0019). */
export type MeshObject = MeshCommand | MeshGenerate;

/** Whether a command is a mesh object of a file, also with the values of expressions. */
export const isMesh = <C extends Command>(c: C): c is Extract<C, MeshCommand> =>
  c.command === "mesh.import" || c.command === "mesh.script";

/** Whether a command is a mesh object: of a file, or made by a tool (ADR 0019). */
export const isMeshObject = <C extends Command>(
  c: C,
): c is Extract<C, MeshObject> => isMesh(c) || c.command === "mesh.generate";

/** A Python script of the project, by its name (#182). */
export const isScript = (name: string) => name.toLowerCase().endsWith(".py");

/** True if a file is the data of a measurement (ADR 0029), e.g. a CSV file. */
export const isData = (name: string) => /\.(csv|tsv|txt)$/i.test(name);

/**
 * What Python made once, with the files that it read: its state, and its final
 * state once it is done.
 */
interface Made<S> {
  files: readonly string[];
  status: S;
  done?: Promise<S>;
}

/** What Python made, by its key. */
type Kept<S> = Map<string, Made<S>>;

/** The state of an error, with the traceback of a script. */
const failed = (message: string, traceback?: string) => ({
  state: "error" as const,
  message,
  ...(traceback ? { traceback } : {}),
});

/** The final state of a mesh of Python: its summary and surfaces, or its error. */
const meshState = ({ info, surfaces = {} }: Inspection): FileState =>
  info.error
    ? failed(info.error, info.traceback)
    : { state: "ready", info, surfaces };

/**
 * The final state of the script of a material: what it made, or its error, with the
 * functions of a file that runs (#424).
 */
const materialState = (info: MaterialInfo): MaterialState =>
  info.error
    ? {
        ...failed(info.error, info.traceback),
        ...(info.functions ? { functions: info.functions } : {}),
      }
    : { state: "ready", info };

/** The final state of a measurement: its points, or its error with the format. */
const measurementState = (info: MeasurementInfo): MeasurementState =>
  info.error ? { ...failed(info.error), info } : { state: "ready", info };

/** The final state of a table: its values, or its error with the format. */
const tableState = (info: TableInfo): TableState =>
  info.error ? { ...failed(info.error), info } : { state: "ready", info };

export class MeshFiles {
  private files = new Map<string, { data: Uint8Array; file: MeshFile }>();
  // the meshes made by scripts (scriptKey) and by tools (generateKey), by their key,
  // with the files that they read
  private made: Kept<FileState> = new Map();
  // the scripts of materials run with parameters (materialKey, #423)
  private materials: Kept<MaterialState> = new Map();
  // the measurements read with their commands (measurementRun, ADR 0029)
  private measurements: Kept<MeasurementState> = new Map();
  // the tables of the ramps of steps read with their steps (tableRun, #684)
  private tables: Kept<TableState> = new Map();
  // the cut surfaces of the drawn meshes (#395), by their mesh (meshCutKey)
  private cuts = new Map<string, CutEntry>();
  private listeners = new Set<() => void>();
  private version = 0;
  private cutVersion = 0;

  constructor(
    private inspector?: Inspector,
    private scripts: {
      write?: Writer;
      make?: Maker;
      generate?: Generator;
      /** Cuts the kept cells of a mesh (#395). */
      cut?: Cutter;
      /** Runs the script of a material once (#423). */
      inspect?: MaterialInspector;
      /** Reads the CSV file of a measurement (ADR 0029). */
      measure?: MeasurementInspector;
      /** Reads the table of the ramp of a step (#684). */
      table?: TableInspector;
    } = {},
  ) {}

  /** Changes with every change of the files, for re-rendering. */
  get revision(): number {
    return this.version;
  }

  get(name: string): MeshFile | undefined {
    return this.files.get(name)?.file;
  }

  has(name: string): boolean {
    return this.files.has(name);
  }

  /** The content of a file. */
  dataOf(name: string): Uint8Array | undefined {
    return this.files.get(name)?.data;
  }

  /** Forget all files, e.g. for a new project. */
  clear(): void {
    this.cuts.clear();
    const kept = this.made.size + this.materials.size + this.measurements.size;
    if (!this.files.size && !kept) return;
    this.files.clear();
    this.made.clear();
    this.materials.clear();
    this.measurements.clear();
    this.notify();
  }

  /** Changes with every cut surface that arrives (#395), for re-rendering. */
  get cutRevision(): number {
    return this.cutVersion;
  }

  /**
   * Cut the drawn meshes (#395), each with its cut (in the coordinates of its file):
   * the latest cut of a mesh is asked for once the one being made has arrived, and
   * the cuts of other meshes are forgotten (all of them without one). Two meshes of
   * one file are cut each, also with different scales of their imports (#442).
   */
  cutMeshes(wanted: readonly MeshCut[]): void {
    const keys = new Set(wanted.map(meshCutKey));
    for (const key of [...this.cuts.keys()]) {
      if (!keys.has(key)) this.cuts.delete(key);
    }
    for (const mesh of wanted) {
      const key = meshCutKey(mesh);
      const entry = this.cuts.get(key);
      const next = { ...mesh, key: cutKey(mesh.cut) };
      if (entry?.wanted.key === next.key) continue;
      if (entry) entry.wanted = next;
      else this.cuts.set(key, { wanted: next });
      this.sendCut(key);
    }
  }

  /**
   * The latest cut surfaces of a drawn mesh by cell type (#395), also of an older
   * cut while the wanted one is being made, or after an error; undefined before the
   * first.
   */
  cutSurfaces(
    mesh: Omit<MeshCut, "cut">,
  ): Record<string, MeshSurface> | undefined {
    return this.cuts.get(meshCutKey(mesh))?.done?.surfaces;
  }

  /**
   * The error of the latest cut of a drawn mesh (#442), with the traceback of
   * Python; undefined once a cut of it arrives.
   */
  cutError(mesh: Omit<MeshCut, "cut">): string | undefined {
    return this.cuts.get(meshCutKey(mesh))?.done?.error;
  }

  /** Ask for the wanted cut of a mesh, unless a cut of it is being made. */
  private sendCut(key: string): void {
    const entry = this.cuts.get(key);
    if (!entry || entry.pending || entry.done?.key === entry.wanted.key) return;
    const { key: asked, source, cut } = entry.wanted;
    const cutter = this.scripts.cut;
    if (!cutter) {
      entry.done = { key: asked, error: "Python is not available." };
      return;
    }
    entry.pending = asked;
    const settle = (done: NonNullable<CutEntry["done"]>) => {
      // forgotten meanwhile, e.g. without a cut or for a new project
      if (this.cuts.get(key) !== entry) return;
      entry.pending = undefined;
      // an error keeps the latest surfaces
      entry.done = done.error ? { ...entry.done, ...done } : done;
      this.cutVersion++;
      this.notify(false);
      this.sendCut(key);
    };
    cutter(source, cut).then(
      (surfaces) => settle({ key: asked, surfaces }),
      (error) => settle({ key: asked, error: (error as Error).message }),
    );
  }

  /** The state of a mesh made by a script, by its key (`scriptKey`). */
  madeStatus(key: string): FileState | undefined {
    return this.made.get(key)?.status;
  }

  /**
   * Make the mesh of a script with parameters, once per key: resolves with its
   * final state; errors of the script (with their traceback) are part of it.
   */
  async make(
    key: string,
    file: string,
    parameters: Record<string, number>,
    item?: string,
  ): Promise<FileState> {
    const { make } = this.scripts;
    return this.produce(
      this.made,
      key,
      [file],
      make && (async () => meshState(await make(file, parameters, item))),
    );
  }

  /**
   * Make the mesh of tools (ADR 0019), once per key (`generateKey`), of the meshes
   * of files and scripts that they take (#438): resolves with its final state; an
   * error of FElupe is part of it. A new version of one of their files makes it
   * again.
   */
  async generate(
    key: string,
    commands: readonly unknown[],
    name: string,
    sources: readonly SourceMesh[] = [],
  ): Promise<FileState> {
    const { generate } = this.scripts;
    return this.produce(
      this.made,
      key,
      sources.map((s) => s.file),
      generate &&
        (async () => meshState(await generate(commands, name, sources))),
    );
  }

  /** The state of the script of a material run once, by its key (`materialKey`). */
  inspectedStatus(key: string): MaterialState | undefined {
    return this.materials.get(key)?.status;
  }

  /**
   * The functions of a file of strain energy functions with their signatures
   * (#424), of its latest run that has them, or undefined.
   */
  functionsOf(file: string): Record<string, Signature> | undefined {
    let functions: Record<string, Signature> | undefined;
    for (const { files, status } of this.materials.values()) {
      if (!files.includes(file)) continue;
      const found =
        status.state === "ready"
          ? status.info.functions
          : status.state === "error"
            ? status.functions
            : undefined;
      functions = found ?? functions;
    }
    return functions;
  }

  /**
   * Run the script of a material once per key (`materialRun`) with parameters
   * (#423), or a strain energy function of a file with the values of its material
   * (#424): resolves with its final state; errors of the script (with their
   * traceback) are part of it. A new version of the file runs it again.
   */
  async inspectMaterial(
    key: string,
    file: string,
    parameters: Record<string, number>,
    material?: Record<string, unknown>,
  ): Promise<MaterialState> {
    const { inspect } = this.scripts;
    return this.produce(
      this.materials,
      key,
      [file],
      inspect &&
        (async () => materialState(await inspect(file, parameters, material))),
    );
  }

  /** The state of a measurement read with its command, by its key (ADR 0029). */
  measuredStatus(key: string): MeasurementState | undefined {
    return this.measurements.get(key)?.status;
  }

  /**
   * Read the CSV file of a measurement with its command once per key
   * (`measurementRun`, ADR 0029): resolves with its final state. A new version of
   * the file reads it again.
   */
  async inspectMeasurement(
    key: string,
    file: string,
    measurement: Record<string, unknown>,
  ): Promise<MeasurementState> {
    const { measure } = this.scripts;
    return this.produce(
      this.measurements,
      key,
      [file],
      measure && (async () => measurementState(await measure(measurement))),
    );
  }

  /** The state of the table of a step read with the step, by its key (#684). */
  tableStatus(key: string): TableState | undefined {
    return this.tables.get(key)?.status;
  }

  /**
   * Read the table of the ramp of a step with the step once per key (`tableRun`,
   * #684): resolves with its final state. A new version of the file reads it
   * again.
   */
  async inspectTable(
    key: string,
    file: string,
    step: Record<string, unknown>,
  ): Promise<TableState> {
    const { table } = this.scripts;
    return this.produce(
      this.tables,
      key,
      [file],
      table && (async () => tableState(await table(step))),
    );
  }

  /** Run Python once per key, and keep the final state of what it made. */
  private async produce<
    S extends FileState | MaterialState | MeasurementState | TableState,
  >(
    kept: Kept<S>,
    key: string,
    files: readonly string[],
    run: (() => Promise<S>) | undefined,
  ): Promise<S> {
    // of a key being made: its final state too, e.g. for a tool of an agent
    const existing = kept.get(key);
    if (existing) return existing.done ?? existing.status;
    const entry: Made<S> = { files, status: { state: "reading" } as S };
    kept.set(key, entry);
    this.notify();
    const set = (status: S) => {
      // replaced or forgotten meanwhile
      if (kept.get(key) !== entry) return status;
      entry.status = status;
      this.notify();
      return status;
    };
    entry.done = (async () => {
      if (!run) return set(failed("Python is not available.") as S);
      try {
        return set(await run());
      } catch (error) {
        return set(failed((error as Error).message) as S);
      }
    })();
    return entry.done;
  }

  /** Forget the made meshes of other keys, e.g. of old parameter values. */
  keepMade(keys: ReadonlySet<string>): void {
    this.keep(this.made, keys);
  }

  /** Forget the runs of the scripts of materials of other keys (#423). */
  keepMaterials(keys: ReadonlySet<string>): void {
    this.keep(this.materials, keys);
  }

  /** Forget the measurements of other keys, e.g. of an old command (ADR 0029). */
  keepMeasurements(keys: ReadonlySet<string>): void {
    this.keep(this.measurements, keys);
  }

  /** Forget the tables of other keys, e.g. of an old step (#684). */
  keepTables(keys: ReadonlySet<string>): void {
    this.keep(this.tables, keys);
  }

  private keep(
    kept: Kept<FileState | MaterialState | MeasurementState | TableState>,
    keys: ReadonlySet<string>,
  ) {
    let changed = false;
    for (const [key, entry] of [...kept]) {
      // a mesh being made, or a script being run, is kept until it is done
      if (keys.has(key) || entry.status.state === "reading") continue;
      kept.delete(key);
      changed = true;
    }
    if (changed) this.notify();
  }

  get names(): string[] {
    return [...this.files.keys()];
  }

  /**
   * Add (or replace) a file and inspect it. Resolves with the final state of the
   * file; errors are part of the state, not thrown.
   */
  async add(name: string, data: Uint8Array): Promise<MeshFile> {
    const key = safeName(name);
    const set = (status: FileState) => {
      const file = { name: key, size: data.byteLength, status };
      this.files.set(key, { data, file });
      this.notify();
      return file;
    };
    set({ state: "reading" });
    // the kept cells of Python are forgotten, and with them the cuts (#395)
    this.cuts.clear();
    // the meshes of a replaced script are made again, the meshes of tools that take
    // a mesh of the file (#438), a replaced script of a material is run again, and
    // a replaced file of a measurement or of a table is read again (ADR 0029, #684)
    for (const kept of [
      this.made,
      this.materials,
      this.measurements,
      this.tables,
    ] as const) {
      for (const [k, entry] of [...kept]) {
        if (entry.files.includes(key)) kept.delete(k);
      }
    }
    // a script, or the CSV file of a measurement, is written into the worker as it
    // is, and run or read with its command
    if (isScript(key) || isData(key)) {
      if (!this.scripts.write)
        return set({ state: "error", message: "Python is not available." });
      try {
        await this.scripts.write(key, data);
        if (this.files.get(key)?.data !== data) return this.get(key)!;
        return set({ state: isScript(key) ? "script" : "data" });
      } catch (error) {
        return set({ state: "error", message: (error as Error).message });
      }
    }
    if (!this.inspector)
      return set({ state: "error", message: "Python is not available." });
    try {
      const { info, surfaces = {} } = await this.inspector(key, data);
      // a newer version of the file may have arrived meanwhile
      if (this.files.get(key)?.data !== data) return this.get(key)!;
      return info.error
        ? set({ state: "error", message: info.error })
        : set({ state: "ready", info, surfaces });
    } catch (error) {
      return set({ state: "error", message: (error as Error).message });
    }
  }

  /** Add the files of a browser file input or a drop. */
  async addFiles(files: Iterable<File>): Promise<MeshFile[]> {
    const added: Promise<MeshFile>[] = [];
    for (const file of files) {
      added.push(
        file
          .arrayBuffer()
          .then((buffer) => this.add(file.name, new Uint8Array(buffer))),
      );
    }
    return Promise.all(added);
  }

  /** Write all files into the worker again, e.g. after it was restarted. */
  async resend(): Promise<void> {
    this.made.clear();
    this.materials.clear();
    this.measurements.clear();
    await Promise.all(
      [...this.files.entries()].map(([name, { data }]) => this.add(name, data)),
    );
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tell the listeners, of a change of the files unless only a cut arrived. */
  private notify(files = true) {
    if (files) this.version++;
    for (const listener of this.listeners) listener();
  }
}

/**
 * The cell types whose faces have a boundary region in FElupe 12.5 (#142, #664):
 * linear and quadratic hexahedrons and tetrahedrons, and the edges of the quads and
 * triangles of 2D models (#175).
 */
export const FACE_CELL_TYPES = [
  "hexahedron",
  "hexahedron20",
  "hexahedron27",
  "tetra",
  "tetra10",
  "quad",
  "quad8",
  "quad9",
  "triangle",
  "triangle6",
];

/**
 * The solid cells of the mesh of a section, with its cell set and its mesh object,
 * if its mesh file is read or its mesh is made.
 */
function sectionSolid(
  commands: readonly Command[],
  section: string,
  files: MeshFiles,
) {
  const sec = commands.find((c) => c.name === section);
  if (sec?.command !== "section.add") return undefined;
  const set = commands.find((c) => c.name === sec.cellset);
  if (
    set?.command !== "cellset.from_tag" &&
    set?.command !== "cellset.from_file"
  )
    return undefined;
  const mesh = commands.find((c) => c.name === set.mesh);
  if (!mesh || !isMeshObject(mesh)) return undefined;
  const status = meshStatus(mesh, commands, files);
  if (status?.state !== "ready") return undefined;
  const choice = solidOf(status.info, cellTypeOf(mesh));
  return "solid" in choice ? { solid: choice.solid, set, mesh } : undefined;
}

/** The type of the solid cells of a section, if its mesh file is read. */
export function sectionCellType(
  commands: readonly Command[],
  section: string,
  files: MeshFiles,
): string | undefined {
  return sectionSolid(commands, section, files)?.solid.cell_type;
}

/**
 * The volume of the cells of a section (#429), the area of 2D cells, if its mesh is
 * read or made: of all solid cells of its mesh, or of those of its tag value, with
 * the scale of an imported mesh. A section of one degenerate cell, e.g. an empty
 * part of a mesh script (#418), has the volume 0.
 */
export function sectionVolume(
  commands: readonly Command[],
  section: string,
  files: MeshFiles,
): number | undefined {
  const found = sectionSolid(commands, section, files);
  if (!found) return undefined;
  const { solid, set, mesh } = found;
  // the cell tag of its mesh, also of a mesh made by tools (#438)
  const tag = tagNames(commands).get(mesh.name);
  const volume =
    set.command === "cellset.from_file"
      ? solid.volume
      : solid.tags
          .find((t) => t.name === tag)
          ?.values.find((v) => v.value === set.value)?.volume;
  if (volume === undefined) return undefined;
  // the value of the scale, also of an expression (#242)
  const resolved = resolvedOf(commands).find((c) => c.name === mesh.name);
  const scale =
    resolved?.command === "mesh.import" && typeof resolved.scale === "number"
      ? resolved.scale
      : 1;
  return volume * scale ** (CELLS_2D.includes(solid.cell_type) ? 2 : 3);
}

/**
 * The sections without volume that are off in every step (#429): of a model with
 * meshes of scripts, whose script leaves out their solid bodies when it runs. The
 * steps keep them as they are.
 */
export function sectionsWithoutVolume(
  commands: readonly Command[],
  files: MeshFiles,
): Set<string> {
  if (!commands.some((c) => c.command === "mesh.script")) return new Set();
  return new Set(
    commands
      .filter((c) => c.command === "section.add")
      .map((c) => c.name)
      .filter((name) => sectionVolume(commands, name, files) === 0),
  );
}

/** The cell type that a mesh object takes, if it names one (not of a tool). */
export const cellTypeOf = (mesh: MeshObject): string | undefined =>
  mesh.command === "mesh.generate" ? undefined : mesh.cell_type;

/**
 * Problems of face sets that need the mesh files (#142): the faces of cells without
 * a boundary region in FElupe, e.g. wedges. Those of the MINI element have boundary
 * regions since FElupe 12.6 (`tetra5`, `triangle4` of `BOUNDARY_REGIONS`).
 */
export function faceSetNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const command of commands) {
    if (command.command !== "faceset.add") continue;
    const type = sectionCellType(commands, command.section, files);
    if (!type) continue;
    if (!FACE_CELL_TYPES.includes(type))
      notes.set(command.name, [
        `The faces of the ${type} cells of '${command.section}' have no boundary region in FElupe. Use hexahedrons, tetrahedrons, quads or triangles, linear or quadratic.`,
      ]);
  }
  return notes;
}

/**
 * The cells whose faces are a contact surface of felupe-contact (#462, #664): it
 * has the boundary regions of linear and quadratic hexahedrons, tetrahedrons, quads
 * and triangles, also of those of the MINI element (felupe-contact 0.4), like
 * `CONTACT_CELLS` of felupe_studio.checks.
 */
const CONTACT_CELL_TYPES = FACE_CELL_TYPES;

/**
 * Problems of contacts between bodies that need the mesh data (#462): a section of
 * cells without a contact surface in felupe-contact, e.g. wedges. Those of the MINI
 * element have one since felupe-contact 0.4 (#664). Like `formulationNotes()`, an
 * issue of the model that blocks Solve, with the message of `contact_problem()` of
 * felupe_studio.checks.
 */
export function contactNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const command of commands) {
    if (command.command !== "bodycontact.add") continue;
    const sections = [
      ...new Set([command.section, command.primary ?? command.section]),
    ];
    const problems = sections.flatMap((section) => {
      const type = sectionCellType(commands, section, files);
      return !type || CONTACT_CELL_TYPES.includes(type)
        ? []
        : [
            `Contact '${command.name}' between bodies: the ${type} cells of '${section}' have no faces for a contact in felupe-contact. Use hexahedrons, tetrahedrons, quads or triangles, linear or quadratic.`,
          ];
    });
    if (problems.length) notes.set(command.name, problems);
  }
  return notes;
}

/**
 * Problems of the formulations of sections that need the mesh data (#420): a
 * formulation that takes some cell types only, e.g. condensed per cell of
 * hexahedrons and quads, and a section of other cells. Like `faceSetNotes()`, an
 * issue of the model that blocks Solve.
 */
export function formulationNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const command of commands) {
    if (command.command !== "section.add") continue;
    const formulation = formulationOf(command.formulation);
    const type = sectionCellType(commands, command.name, files);
    const problem =
      formulation && type && cellProblem(command.name, formulation, type);
    if (problem) notes.set(command.name, [problem]);
  }
  return notes;
}

/**
 * The number of the cells of a section and of its reversed and distorted cells
 * (#594), if its mesh is read or made: of all solid cells of its mesh, or of those
 * of its tag value.
 */
export function sectionOrientations(
  commands: readonly Command[],
  section: string,
  files: MeshFiles,
): (Required<Orientations> & { cells: number }) | undefined {
  const found = sectionSolid(commands, section, files);
  if (!found) return undefined;
  const { solid, set, mesh } = found;
  // the cell tag of its mesh, also of a mesh made by tools (#438)
  const tag = tagNames(commands).get(mesh.name);
  const entry =
    set.command === "cellset.from_file"
      ? solid
      : solid.tags
          .find((t) => t.name === tag)
          ?.values.find((v) => v.value === set.value);
  if (!entry) return undefined;
  return {
    cells: entry.cells,
    reversed: entry.reversed ?? 0,
    distorted: entry.distorted ?? 0,
  };
}

/**
 * The orientations of the cells of the sections (#594), with the messages of
 * `orientation_messages()` of felupe_studio.checks: `issues` of the distorted cells,
 * negative or zero at some of their quadrature points, which no reordering of their
 * points fixes, an issue of the model that blocks Solve like `formulationNotes()`;
 * `notes` of the reversed cells, whose points the script reorders, which do not
 * block Solve. A section without volume (#429) has neither.
 */
export function orientationNotes(
  commands: readonly Command[],
  files: MeshFiles,
): { issues: Map<string, string[]>; notes: Map<string, string[]> } {
  const issues = new Map<string, string[]>();
  const notes = new Map<string, string[]>();
  const withoutVolume = sectionsWithoutVolume(commands, files);
  for (const command of commands) {
    if (command.command !== "section.add" || withoutVolume.has(command.name))
      continue;
    const found = sectionOrientations(commands, command.name, files);
    if (!found) continue;
    const { cells, reversed, distorted } = found;
    const name = command.name;
    if (reversed)
      notes.set(name, [
        `${reversed} of ${cells} cells of '${name}' are reversed (negative volume): their points are reordered when the model is solved.`,
      ]);
    if (distorted)
      issues.set(name, [
        `${distorted} of ${cells} cells of '${name}' are distorted (negative or zero volume at some of their points): no reordering of their points fixes them. Correct the mesh.`,
      ]);
  }
  return { issues, notes };
}

/**
 * The names of the files next to the project that a model uses, once each: of its
 * meshes (`file` of `mesh.import` and of `mesh.script`, #182) and of its
 * user-defined materials (`material.script`, ADR 0025).
 */
export { projectFileNames };

/**
 * The values of the parameters of the model (#180), an int or a float each, also of
 * the derived parameters (ADR 0021).
 */
export { parameterValues };

/**
 * The parameters of a script of a mesh (#182) or of a constitutive model of a file
 * (ADR 0025): the listed ones, or all parameters of the model.
 */
export function scriptParameters(
  script: MeshScript | MaterialConstitutive,
  commands: readonly Command[],
): Record<string, number> {
  const values = parameterValues(commands);
  const names = script.parameters ?? Object.keys(values);
  return Object.fromEntries(
    names.filter((n) => n in values).map((n) => [n, values[n]]),
  );
}

/** The key of the mesh of a script: its file, item and parameter values. */
export function scriptKey(
  mesh: MeshScript,
  commands: readonly Command[],
): string {
  return JSON.stringify([
    mesh.file,
    mesh.item ?? null,
    scriptParameters(mesh, commands),
  ]);
}

/**
 * The commands with other values of their free parameters, e.g. of a run of a tool
 * of an agent (#423): a value of a derived parameter makes it free.
 */
export function withParameters(
  commands: readonly Command[],
  values: Readonly<Record<string, number>>,
): Command[] {
  return commands.map((c) =>
    c.command === "parameter.add" && c.name in values
      ? { command: "parameter.add", name: c.name, value: values[c.name] }
      : c,
  );
}

/** The run of the file of a material before a job (#423, #424). */
export interface MaterialRun {
  /** The key of the run: its file and what it runs with. */
  key: string;
  /** The parameters that a constitutive model of a file gets as variables. */
  parameters: Record<string, number>;
  /** The command of a strain energy function with the values of its expressions. */
  material?: Record<string, unknown>;
}

/**
 * The run of the file of a material before a job: a constitutive model of a file
 * with the values of its parameters (#423), a strain energy function of a file with
 * the values of its material (#424). The key is its file and these values.
 */
export function materialRun(
  material: MaterialScript,
  commands: readonly Command[],
): MaterialRun {
  if (material.kind === "constitutive") {
    const parameters = scriptParameters(material, commands);
    return { key: JSON.stringify([material.file, parameters]), parameters };
  }
  const resolved = (resolvedOf(commands).find(
    (c) => c.name === material.name,
  ) ?? material) as unknown as Record<string, unknown>;
  // without its name, so a renamed material keeps its run
  const key = JSON.stringify([material.file, { ...resolved, name: null }]);
  return { key, parameters: {}, material: resolved };
}

/**
 * The state of the script of a material (#423): of its file, or of its run with the
 * parameters of the model (undefined if the file is not loaded or the run is not
 * asked for yet).
 */
export function materialStatus(
  material: MaterialScript,
  commands: readonly Command[],
  files: MeshFiles,
): MaterialState | undefined {
  const status = files.get(material.file)?.status;
  if (status?.state === "script")
    return files.inspectedStatus(materialRun(material, commands).key);
  // a mesh file or the data of a measurement named like a script
  if (status?.state === "ready" || status?.state === "data")
    return failed(`'${material.file}' is not a Python script.`);
  return status;
}

// the commands with the values of their expressions, once per command list
const RESOLVED = new WeakMap<readonly Command[], readonly Command[]>();

/** The commands with the values of their expressions (#242), by the schema. */
export function resolvedOf(commands: readonly Command[]): readonly Command[] {
  let resolved = RESOLVED.get(commands);
  if (!resolved) {
    resolved = resolveCommands(commands).commands as unknown as Command[];
    RESOLVED.set(commands, resolved);
  }
  return resolved;
}

/**
 * The mesh objects that make a mesh of tools (ADR 0019), with the values of their
 * expressions: the mesh and the meshes that it takes, recursively, in the order of
 * the model, up to the meshes of files and scripts (#438).
 */
function chainOf(mesh: MeshGenerate, commands: readonly Command[]) {
  const resolved = resolvedOf(commands);
  const meshes = new Map(
    resolved.flatMap((c) => (isMeshObject(c) ? [[c.name, c] as const] : [])),
  );
  const needed = new Set<string>();
  const visit = (name: string) => {
    const command = meshes.get(name);
    if (!command || needed.has(name)) return;
    needed.add(name);
    if (command.command === "mesh.generate")
      for (const input of inputsOf(command)) visit(input);
  };
  visit(mesh.name);
  const chain = resolved.filter(
    (c): c is Extract<Command, MeshObject> =>
      isMeshObject(c) && needed.has(c.name),
  );
  return {
    tools: chain.filter(
      (c): c is MeshGenerate => c.command === "mesh.generate",
    ),
    sources: chain.filter((c): c is MeshCommand => isMesh(c)),
  };
}

/**
 * The commands of the tools that make a mesh (ADR 0019), with the values of their
 * expressions: the mesh and the meshes made by tools that it takes, recursively, in
 * the order of the model; none if an expression of them has a problem.
 */
export function generateChain(
  mesh: MeshGenerate,
  commands: readonly Command[],
): MeshGenerate[] {
  const { tools } = chainOf(mesh, commands);
  return tools.some((c) => c.name === mesh.name) ? tools : [];
}

/**
 * A mesh of a file or of a script as the tools take it (#438), like the script: the
 * arguments of `volume_cells()` or `run_mesh_script()`, with the values of their
 * expressions.
 */
function sourceMesh(
  mesh: MeshCommand,
  commands: readonly Command[],
): SourceMesh {
  const dim = is2d(analysisOf(commands)) ? 2 : 3;
  const own =
    mesh.command === "mesh.script"
      ? {
          parameters: scriptParameters(mesh, commands),
          ...(mesh.item ? { item: mesh.item } : {}),
        }
      : typeof mesh.scale === "number" && mesh.scale !== 1
        ? { scale: mesh.scale }
        : {};
  return {
    name: mesh.name,
    file: mesh.file,
    ...own,
    ...(mesh.tag ? { tag: mesh.tag } : {}),
    ...(mesh.cell_type ? { cell_type: mesh.cell_type } : {}),
    dim,
  };
}

/**
 * The meshes of files and scripts that the tools of a mesh take (#438), which the
 * worker takes as the script does; undefined until each of them is read or made and
 * fits the model (no file note), and their cells fit the tools (`readProblems()`).
 */
export function generateSources(
  mesh: MeshGenerate,
  commands: readonly Command[],
  files: MeshFiles,
): SourceMesh[] | undefined {
  const { tools, sources } = chainOf(mesh, commands);
  const ready = sources.every(
    (source) =>
      meshStatus(source, commands, files)?.state === "ready" &&
      !fileNote(source, commands, files),
  );
  if (!ready || tools.some((t) => readProblems(t, commands, files).length))
    return undefined;
  return sources.map((source) => sourceMesh(source, commands));
}

/**
 * The dimensions of the meshes of files and scripts of the model that are read
 * (#438): of the type of their solid cells.
 */
function readDimensions(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, MeshDimension> {
  const known = new Map<string, MeshDimension>();
  for (const mesh of commands) {
    if (!isMesh(mesh)) continue;
    const status = meshStatus(mesh, commands, files);
    if (status?.state !== "ready") continue;
    const choice = solidOf(status.info, mesh.cell_type);
    if (!("solid" in choice)) continue;
    const type = choice.solid.cell_type;
    const dim = CELLS_2D.includes(type) ? 2 : 3;
    known.set(mesh.name, { points: dim, cells: dim, cell_type: type });
  }
  return known;
}

/**
 * The dimensions and cell types of the meshes of the model, also of the read meshes
 * of files and scripts (#438), e.g. for the cell types that a mesh converts to in
 * the form (#661).
 */
export const meshDimensions = (
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, MeshDimension> =>
  dimensions(commands, readDimensions(commands, files));

/**
 * Why the inputs of a tool do not fit it by the cell types of the read meshes of
 * files and scripts (#438), e.g. a stack of an imported mesh of tetrahedrons and a
 * cube: the rules of the commands do not know them (`inputProblems()` without the
 * problems of the commands alone).
 */
export function readProblems(
  mesh: MeshGenerate,
  commands: readonly Command[],
  files: MeshFiles,
): string[] {
  const read = readDimensions(commands, files);
  if (!read.size) return [];
  const before = new Set(inputProblems(mesh, dimensions(commands)));
  return inputProblems(mesh, dimensions(commands, read)).filter(
    (problem) => !before.has(problem),
  );
}

/** The meshes that a tool takes (ADR 0019), none of a primitive. */
export const inputsOf = (mesh: MeshGenerate): readonly string[] =>
  "inputs" in mesh ? mesh.inputs : [];

/**
 * The key of the mesh of tools: its name, its chain with values and the meshes of
 * files and scripts that it takes (#438).
 */
export function generateKey(
  mesh: MeshGenerate,
  commands: readonly Command[],
): string {
  const { sources } = chainOf(mesh, commands);
  return JSON.stringify([
    mesh.name,
    generateChain(mesh, commands),
    ...(sources.length
      ? [sources.map((source) => sourceMesh(source, commands))]
      : []),
  ]);
}

/**
 * The state of the mesh of a mesh object: the read file of an import, the mesh a
 * script made with the parameters of the model, or the mesh of tools (undefined if
 * the file is not loaded or the mesh is not asked for yet).
 */
export function meshStatus(
  mesh: MeshObject,
  commands: readonly Command[],
  files: MeshFiles,
): FileState | undefined {
  if (mesh.command === "mesh.generate")
    return files.madeStatus(generateKey(mesh, commands));
  const status = files.get(mesh.file)?.status;
  if (mesh.command === "mesh.import" || status?.state !== "script")
    return status;
  return files.madeStatus(scriptKey(mesh, commands));
}

/** The key of a cut (#395). */
export const cutKey = (cut: Cut) =>
  JSON.stringify([cut.axis, cut.value, cut.half]);

/**
 * The key of the cut of a drawn mesh (#395): its name and the request that made its
 * mesh. So a mesh made anew is drawn whole until its first cut arrives, and two
 * meshes of one source get a cut each, e.g. imports of a file with different scales
 * (#442).
 */
const meshCutKey = ({ name, source }: Omit<MeshCut, "cut">) =>
  JSON.stringify([name, source]);

/**
 * The request that made the mesh of a mesh object (#395): the read of its file, the
 * run of its script with the parameters of the model, or its tools; undefined if
 * its file is not loaded.
 */
export function meshSource(
  mesh: MeshObject,
  commands: readonly Command[],
  files: MeshFiles,
): MeshSource | undefined {
  if (mesh.command === "mesh.generate") {
    const chain = generateChain(mesh, commands);
    const sources = generateSources(mesh, commands, files);
    if (!chain.length || !sources) return undefined;
    return {
      type: "generate-mesh",
      commands: chain,
      name: mesh.name,
      ...(sources.length ? { sources } : {}),
    };
  }
  const state = files.get(mesh.file)?.status.state;
  if (mesh.command === "mesh.import" || state !== "script")
    return state ? { type: "inspect-mesh", name: mesh.file } : undefined;
  return {
    type: "make-mesh",
    file: mesh.file,
    parameters: scriptParameters(mesh, commands),
    ...(mesh.item ? { item: mesh.item } : {}),
  };
}

/**
 * Make the meshes of the scripts (#182) and of the tools (ADR 0019) of a model that
 * are not made yet.
 */
export function makeMeshes(
  commands: readonly Command[],
  files: MeshFiles,
): void {
  const keys = new Set<string>();
  for (const mesh of commands) {
    if (mesh.command === "mesh.generate") {
      const chain = generateChain(mesh, commands);
      // once the meshes of files and scripts that it takes are read (#438)
      const sources = generateSources(mesh, commands, files);
      if (!chain.length || !sources) continue;
      const key = generateKey(mesh, commands);
      keys.add(key);
      void files.generate(key, chain, mesh.name, sources);
      continue;
    }
    if (mesh.command !== "mesh.script") continue;
    if (files.get(mesh.file)?.status.state !== "script") continue;
    const key = scriptKey(mesh, commands);
    keys.add(key);
    void files.make(
      key,
      mesh.file,
      scriptParameters(mesh, commands),
      mesh.item,
    );
  }
  files.keepMade(keys);
}

/**
 * Run the scripts of the materials of a model (#423) that are not run yet with the
 * parameters of the model, so their errors are notes before a job.
 */
export function inspectMaterials(
  commands: readonly Command[],
  files: MeshFiles,
): void {
  const keys = new Set<string>();
  for (const material of commands) {
    if (material.command !== "material.script") continue;
    if (files.get(material.file)?.status.state !== "script") continue;
    const run = materialRun(material, commands);
    keys.add(run.key);
    void files.inspectMaterial(
      run.key,
      material.file,
      run.parameters,
      run.material,
    );
  }
  files.keepMaterials(keys);
}

/**
 * Messages for meshes and materials of the model whose file is not loaded or not
 * usable.
 */
export function fileNotes(
  commands: readonly Command[],
  files: MeshFiles,
): Map<string, string[]> {
  const notes = new Map<string, string[]>();
  for (const command of commands) {
    const note =
      command.command === "mesh.generate"
        ? toolNote(command, commands, files)
        : isMesh(command)
          ? fileNote(command, commands, files)
          : command.command === "material.script"
            ? scriptNote(command, commands, files)
            : command.command === "step.add"
              ? tableNote(command, files)
              : undefined;
    if (note) notes.set(command.name, [note]);
  }
  return notes;
}

/**
 * Why the table of the ramp of a step (#684) is not usable: it is not loaded, or it
 * is not a CSV file. A note that blocks Solve, like a mesh file.
 */
function tableNote(command: StepAdd, files: MeshFiles): string | undefined {
  const table = command.ramp?.table;
  if (!table) return undefined;
  const file = files.get(table.file);
  if (!file)
    return `The table '${table.file}' is not loaded. Choose it in the properties.`;
  if (file.status.state !== "data" && file.status.state !== "reading")
    return `'${table.file}' is not a table: a table is a CSV file.`;
  return undefined;
}

/**
 * Why the script of a material (ADR 0025) is not loaded or not usable: the error of
 * its run with the parameters of the model (#423).
 */
function scriptNote(
  command: MaterialScript,
  commands: readonly Command[],
  files: MeshFiles,
): string | undefined {
  const status = materialStatus(command, commands, files);
  if (!files.get(command.file))
    return `The script '${command.file}' is not loaded. Choose it in the properties.`;
  return status?.state === "error"
    ? `${command.file}: ${status.message}`
    : undefined;
}

/**
 * An error of FElupe in the tool of a made mesh (ADR 0019), or an input that does
 * not fit it by the cell type of its read file or script (#438).
 */
function toolNote(
  command: MeshGenerate,
  commands: readonly Command[],
  files: MeshFiles,
): string | undefined {
  const [problem] = readProblems(command, commands, files);
  if (problem) return problem;
  const status = meshStatus(command, commands, files);
  return status?.state === "error"
    ? `${command.tool}: ${status.message}`
    : undefined;
}

/** Why the file of a mesh is not loaded or not usable. */
function fileNote(
  command: MeshCommand,
  commands: readonly Command[],
  files: MeshFiles,
): string | undefined {
  const file = files.get(command.file);
  const script = command.command === "mesh.script";
  if (!file)
    return `The ${script ? "script" : "file"} '${command.file}' is not loaded. Choose it in the properties.`;
  // a mesh file named like a script
  if (script && file.status.state === "ready")
    return `'${command.file}' is not a Python script.`;
  // the data of a measurement (ADR 0029)
  if (file.status.state === "data")
    return `'${command.file}' is the data of a measurement, not a ${script ? "Python script" : "mesh file"}.`;
  const status = meshStatus(command, commands, files);
  if (status?.state === "error") return `${command.file}: ${status.message}`;
  if (status?.state !== "ready") return undefined;
  return cellsNote(command, commands, status.info);
}

/** Why the cells of a read mesh do not fit the model. */
function cellsNote(
  command: MeshCommand,
  commands: readonly Command[],
  info: MeshInfo,
): string | undefined {
  const choice = solidOf(info, command.cell_type);
  if ("problem" in choice) return choice.problem;
  const source =
    command.command === "mesh.script"
      ? `The mesh of '${command.file}'${command.item ? ` ['${command.item}']` : ""}`
      : `The file '${command.file}'`;
  // the cells of the type of the analysis (#175); the 2D cells of a 3D model, given
  // by their cell type, are a construction mesh (#438)
  const cellType = choice.solid.cell_type;
  const planar = CELLS_2D.includes(cellType);
  if (planar !== is2d(analysisOf(commands)) && !(planar && command.cell_type))
    return planar
      ? `${source} has ${cellType} cells, which are 2D cells: set the analysis of the settings to plane strain or axisymmetric, or take them as a construction mesh with the cell type ${cellType}, e.g. a profile to revolve.`
      : `${source} has ${cellType} cells, but a 2D model has 2D cells (triangles or quads).`;
  if (!command.tag || choice.solid.tags.some((t) => t.name === command.tag))
    return undefined;
  const subject = command.cell_type
    ? `The ${command.cell_type} cells of ${source.replace("The ", "the ")} have`
    : `${source} has`;
  return `${subject} no cell tag '${command.tag}'.`;
}
