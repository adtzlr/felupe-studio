// The project of the app: opening files, archives and samples, saving, a new project,
// and its session in the browser.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import {
  ARCHIVE_SUFFIX,
  isArchiveName,
  isZip,
  mediaType,
  stemOf,
  SUFFIX,
} from "../core/files";
import type { JobRunner } from "../core/jobs";
import { isScript, type MeshFiles, projectFileNames } from "../core/meshfiles";
import { REGISTRY } from "../core/registry";
import type { Save, SaveHandle } from "../core/save";
import type { RibbonItem } from "../core/ribbon";
import { type Sample, sampleFiles } from "../core/samples";
import { SCHEMA_VERSION } from "../core/schema";
import type { Session, SessionStorage } from "../core/session";
import type { ModelStore } from "../core/store";
import type { RuntimeClient } from "../worker/client";
import { safeName } from "../worker/files";
import { parametersOf } from "./ParametersDialog";
import type { Scripts } from "./useScripts";
import { useSession } from "./useSession";

/** An error, or a note (`info`), e.g. of the files of an archive that were not used. */
export interface Banner {
  title: string;
  lines: string[];
  info?: boolean;
}

interface Options {
  store: ModelStore;
  files: MeshFiles;
  /** The scripts in the editor: saving the project saves them too. */
  scripts: Pick<Scripts, "edited" | "text" | "discard">;
  client?: RuntimeClient;
  jobs?: JobRunner;
  session?: SessionStorage;
  /**
   * Save a file: with the save dialog of the system, else as a download, also
   * if the browser refuses the dialog.
   */
  save: Save;
  fetchSample?: typeof fetch;
  /** A project was opened or started: the selection and the hidden objects go. */
  onReset: () => void;
  /** Mesh files to import: one file, or none after several files were kept. */
  onImport: (file?: File) => void;
  /** A command to create, e.g. a mesh script with a script that was opened alone. */
  onCreate: (item: RibbonItem) => void;
  /** The parameters of a project that is opened, before its meshes are made. */
  onParameters: (project: string) => void;
}

const isProject = (file: File) =>
  file.name.endsWith(SUFFIX) || file.name.endsWith(".json");

/** A project archive: named `.zip`, or a ZIP file by its first bytes. */
const isArchive = async (file: File) =>
  file.name.endsWith(".zip") ||
  isZip(new Uint8Array(await file.slice(0, 4).arrayBuffer()));

/**
 * The files of a list with the contents of its archives: the project of an archive
 * first, its name, and the files that the project does not use.
 */
async function unpack(
  list: File[],
): Promise<
  { opened: File[]; archive?: string; ignored: string[] } | { error: Banner }
> {
  let opened: File[] = [];
  let archive: string | undefined;
  const ignored: string[] = [];
  for (const file of list) {
    if (!(await isArchive(file))) {
      opened.push(file);
      continue;
    }
    const { readArchive } = await import("../core/archive");
    try {
      const content = readArchive(new Uint8Array(await file.arrayBuffer()));
      if (content.project) {
        opened = [content.project, ...opened];
        archive = `${stemOf(file.name)}${ARCHIVE_SUFFIX}`;
      }
      opened.push(...content.files);
      ignored.push(...content.ignored);
    } catch (e) {
      return {
        error: {
          title: `${file.name} could not be opened.`,
          lines: [e instanceof Error ? e.message : String(e)],
        },
      };
    }
  }
  return { opened, archive, ignored };
}

export function useProject(options: Options) {
  const { store, files, scripts, client, jobs, session, save, fetchSample } =
    options;
  // the callbacks of the latest render, e.g. for the memoized openFiles
  const latest = useRef(options);
  latest.current = options;

  const [fileName, setFileName] = useState(`untitled${SUFFIX}`);
  // the name of the last saved or opened project file: a renamed project is not
  // saved until it is saved under its new name
  const [savedName, setSavedName] = useState(fileName);
  // a new project is a project file until its first mesh file, then an archive
  //; a project that was opened, restored or saved keeps its format
  const [fresh, setFresh] = useState(() => store.commands.length === 0);
  const meshCount = projectFileNames(store.commands).length;
  const meshesBefore = useRef(meshCount);
  const archiveName = `${stemOf(fileName)}${ARCHIVE_SUFFIX}`;
  /** Keep the files in the project from now on: a project file has only their names. */
  const becomeArchive = () => {
    if (isArchiveName(fileName)) return;
    // the format of a new project changes, it is not renamed
    if (fresh && savedName === fileName) setSavedName(archiveName);
    setFileName(archiveName);
  };
  useEffect(() => {
    const before = meshesBefore.current;
    meshesBefore.current = meshCount;
    if (!fresh || before > 0 || meshCount === 0) return;
    becomeArchive();
    setFresh(false);
  }, [meshCount]);
  // the command list of the last saved or opened project file; none for a restored
  // session with unsaved changes
  const [saved, setSaved] = useState<typeof store.commands | undefined>(
    store.commands,
  );
  const [savedReplacements, setSavedReplacements] = useState(
    files.replacements,
  );
  const modified =
    store.commands !== saved ||
    fileName !== savedName ||
    files.replacements !== savedReplacements ||
    scripts.edited.length > 0;
  // the file of the last save in the save dialog, written again by *Save
  // project*; in memory only, so the first save after a reload asks again
  const [file, setFile] = useState<SaveHandle>();
  const [error, setError] = useState<Banner>();
  const failed = (title: string) => (reason: unknown) =>
    setError({
      title,
      lines: [reason instanceof Error ? reason.message : String(reason)],
    });

  // the project module (with the schema validator) is loaded on first use; a project
  // replaces the mesh files of the previous one
  const openProject = useCallback(
    async (file: File, name = file.name) => {
      const { parse, ProjectError } = await import("../core/project");
      try {
        const document = parse(await file.text());
        files.clear();
        setFresh(false);
        store.load(document);
        latest.current.onReset();
        setFileName(name);
        setSavedName(name);
        setSaved(store.commands);
        setSavedReplacements(files.replacements);
        setFile(undefined);
        setError(undefined);
        return true;
      } catch (e) {
        const lines =
          e instanceof ProjectError
            ? [`${file.name}:`, ...e.errors]
            : [String(e)];
        setError({ title: "The project could not be opened.", lines });
        return false;
      }
    },
    [store, files],
  );

  /**
   * Open mesh files without a project: scripts that make meshes are kept,
   * and one alone is used by a new mesh script; other files are imported.
   */
  const openMeshFiles = async (meshes: File[]) => {
    const scripts = meshes.filter((file) => isScript(file.name));
    const others = meshes.filter((file) => !isScript(file.name));
    if (scripts.length) await files.addFiles(scripts);
    if (others.length === 1) {
      latest.current.onImport(others[0]);
    } else if (others.length > 1) {
      await files.addFiles(others);
      latest.current.onImport();
    } else if (scripts.length === 1) {
      latest.current.onCreate({
        id: "mesh.script",
        type: "mesh.script",
        label: REGISTRY["mesh.script"].label,
        preset: { file: safeName(scripts[0].name) },
      });
    }
  };

  // a project that replaces a model with unsaved changes is opened after asking
  const [opening, setOpening] = useState<{ files: File[]; name: string }>();

  /**
   * Open a project with its mesh files, after asking if there are unsaved changes
   * (unless `confirmed`). Its parameters are shown before its meshes are made.
   */
  const openWithProject = async (
    file: File,
    {
      list,
      meshes,
      ignored,
      name,
      confirmed,
    }: {
      list: File[];
      meshes: File[];
      ignored: string[];
      name: string;
      confirmed: boolean;
    },
  ) => {
    if (!confirmed && store.commands.length > 0 && modified) {
      setOpening({ files: list, name });
      return;
    }
    if (!(await openProject(file, name))) return;
    // in the local runtime also its scripts, which run on this computer
    if (
      parametersOf(store.commands).length ||
      (client?.local && projectFileNames(store.commands).some(isScript))
    )
      latest.current.onParameters(name);
    await files.addFiles(meshes);
    if (ignored.length) {
      setError({
        title: `Files not used by ${name} were not opened:`,
        lines: ignored,
        info: true,
      });
    }
  };

  /**
   * Open files: a project file with its mesh files, a project archive, or mesh files to
   * import. Asks if there are unsaved changes (unless `confirmed`). `name` is the name
   * of the project if not that of its file, e.g. of a sample.
   */
  const openFiles = useCallback(
    async (
      list: File[],
      {
        confirmed = false,
        name: given,
      }: { confirmed?: boolean; name?: string } = {},
    ) => {
      const unpacked = await unpack(list);
      if ("error" in unpacked) {
        setError(unpacked.error);
        return;
      }
      const { opened, archive, ignored } = unpacked;
      const projects = opened.filter(isProject);
      const meshes = opened.filter((file) => !isProject(file));
      if (projects.length > 1) {
        setError({
          title: "Open one project file at a time.",
          lines: projects.map((f) => f.name),
        });
        return;
      }
      if (projects.length === 1) {
        const name = given ?? archive ?? projects[0].name;
        await openWithProject(projects[0], {
          list,
          meshes,
          ignored,
          name,
          confirmed,
        });
        return;
      }
      await openMeshFiles(meshes);
    },
    [files, openProject, store, modified],
  );

  /** Open the project that was asked for, after the confirmation. */
  const confirmOpening = () => {
    if (!opening) return;
    setOpening(undefined);
    void openFiles(opening.files, { confirmed: true, name: opening.name });
  };

  const restoreSession = async (restored: Session) => {
    const { parse } = await import("../core/project");
    const document = parse(restored.project);
    setFresh(false);
    store.load(document);
    setFileName(restored.fileName);
    setSavedName(restored.fileName);
    setSaved(restored.modified ? undefined : store.commands);
    setFile(undefined);
    await files.addFiles(
      restored.files.map((f) => new File([f.data as BlobPart], f.name)),
    );
  };
  const kept = useSession(session, {
    store,
    files,
    fileName,
    modified,
    onRestore: restoreSession,
  });

  const [confirmNew, setConfirmNew] = useState(false);
  const newProject = () => {
    jobs?.forget();
    store.load({ schema_version: SCHEMA_VERSION as 5, commands: [] });
    files.clear();
    setFresh(true);
    setFileName(`untitled${SUFFIX}`);
    setSavedName(`untitled${SUFFIX}`);
    setSaved(store.commands);
    setSavedReplacements(files.replacements);
    setFile(undefined);
    latest.current.onReset();
    setError(undefined);
    setConfirmNew(false);
  };
  /** A new project, after asking if the model has unsaved changes. */
  const requestNew = () =>
    store.commands.length > 0 && modified ? setConfirmNew(true) : newProject();

  /** Open a sample: an archive with its mesh files. */
  const openSample = async (sample: Sample) => {
    try {
      const list = await sampleFiles(
        sample,
        document.baseURI,
        fetchSample ?? ((...args) => fetch(...args)),
      );
      await openFiles(list, {
        confirmed: true,
        name: `${sample.id}${ARCHIVE_SUFFIX}`,
      });
    } catch (error) {
      failed("The sample could not be opened.")(error);
    }
  };

  /**
   * Save the project in the format of the suffix: a project file, or an archive with
   * the mesh files and optionally the script. The name chosen in the save dialog is
   * that of the project; `into` is its saved file, written again without the dialog.
   */
  const saveProject = async (
    name: string,
    {
      script: withScript = false,
      into,
    }: { script?: boolean; into?: SaveHandle } = {},
  ) => {
    scripts.edited.forEach(saveScript);
    // the project when it is saved: the dialog is modal
    const document = store.document;
    const commands = store.commands;
    const { replacements } = files;
    let missing: string[] = [];
    let noScript = false;
    const make = async (chosen: string) => {
      const { serialize } = await import("../core/project");
      const project = serialize(document);
      if (!isArchiveName(chosen)) return project;
      let script: string | undefined;
      if (withScript && client) {
        try {
          script = await client.script(project);
        } catch (e) {
          noScript = true;
          throw e;
        }
      }
      const { writeArchive } = await import("../core/archive");
      const names = projectFileNames(commands);
      missing = names.filter((file) => !files.dataOf(file));
      const archive = writeArchive({
        name: stemOf(chosen),
        project,
        files: names.flatMap((file) => {
          const data = files.dataOf(file);
          return data ? [{ name: file, data }] : [];
        }),
        script,
      });
      return new Blob([archive], { type: mediaType(chosen) });
    };
    let done;
    try {
      done = await save({ name, kind: "project", into }, make);
    } catch (e) {
      failed(
        noScript
          ? "The script could not be made; the project was not saved."
          : "The project could not be saved.",
      )(e);
      return;
    }
    // Cancel of the save dialog
    if (!done) return;
    if (missing.length) {
      setError({
        title: `${done.name} was saved without these mesh files, which are not loaded:`,
        lines: missing,
        info: true,
      });
    }
    setFileName(done.name);
    setSavedName(done.name);
    setFile(done.handle);
    setFresh(false);
    setSaved(commands);
    setSavedReplacements(replacements);
  };
  /**
   * Write a file made in the app, e.g. by an agent. It exists nowhere else, so a
   * project file becomes an archive.
   */
  const writeFile = async (name: string, data: Uint8Array) => {
    becomeArchive();
    await files.add(name, data);
  };
  /** Save the edited text of a script in the project, which runs it. */
  const saveScript = (name: string) => {
    void writeFile(name, new TextEncoder().encode(scripts.text(name)));
    scripts.discard(name);
  };
  /** Save the project: into the file of its last save, if any, else as a new one. */
  const saveCurrent = () => {
    const name = scripts.edited.length > 0 ? archiveName : fileName;
    return saveProject(name, { into: file?.name === name ? file : undefined });
  };

  return {
    fileName,
    /** The file that *Save project* writes into again, if any. */
    savesInto: file?.name === fileName ? file.name : undefined,
    /**
     * A new name without saving: the next save and the exports take it; the
     * next save asks for the file again.
     */
    rename: (name: string) => {
      setFileName(name);
      setFile(undefined);
    },
    modified,
    error,
    setError,
    failed,
    openFiles,
    opening,
    confirmOpening,
    cancelOpening: () => setOpening(undefined),
    kept,
    confirmNew,
    newProject,
    requestNew,
    cancelNew: () => setConfirmNew(false),
    openSample,
    writeFile,
    saveScript,
    saveProject,
    save: saveCurrent,
  };
}

export type Project = ReturnType<typeof useProject>;
