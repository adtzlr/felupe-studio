import { useEffect, useRef, useState } from "preact/hooks";
import { mediaType } from "../core/files";
import type { SavePicker } from "../core/save";
import { JobRunner, runsOf, solveBlocker } from "../core/jobs";
import { CurvesCache } from "../core/materialcurves";
import type { FitMaterial } from "../core/materialfit";
import { inspectMeasurements, measurementNotes } from "../core/measurements";
import { inspectTables, tableNotes } from "../core/tables";
import {
  contactNotes,
  faceSetNotes,
  formulationNotes,
  fileNotes,
  inspectMaterials,
  makeMeshes,
  MeshFiles,
  orientationNotes,
} from "../core/meshfiles";
import { notes as modelNotes } from "../core/validate";
import type { Sample } from "../core/samples";
import type { ModelStore } from "../core/store";
import type { SessionStorage } from "../core/session";
import type { UpdateWatcher } from "../updates";
import type { RuntimeClient } from "../worker/client";
import type { Cut } from "../worker/protocol";
import { hasAgent } from "../agent/connection";
import { type ScriptCommand, scriptTemplate } from "../core/templates";
import { ErrorBanner, ReportBanner, UpdateBanner } from "./Banners";
import { Dialogs, useDialogs } from "./Dialogs";
import { Footer, focusCommandLine } from "./Footer";
import { Header } from "./Header";
import {
  useCapabilities,
  useMedia,
  useMeshFiles,
  useRuntime,
  useStore,
} from "./hooks";
import { Inspector } from "./Inspector";
import { JobPanel } from "./JobPanel";
import { ResultsPane, ResultsRibbon } from "./ResultsPane";
import { Ribbon, type Workspace } from "./Ribbon";
import { fileOf, hasFile } from "./FileStatus";
import { ScriptPane } from "./ScriptPane";
import { Sidebar } from "./Sidebar";
import { useAppAgent } from "./useAgent";
import { useDrawer } from "./useDrawer";
import { useExports } from "./useExports";
import { useScripts } from "./useScripts";
import { useProject } from "./useProject";
import { REFUSED, useSaver } from "./useSaver";
import { useResults } from "./useResults";
import { useResultsFile } from "./useResultsFile";
import { useSamples } from "./useSamples";
import {
  groupMenu,
  objectMenu,
  type SolveJob,
  useSelection,
} from "./useSelection";
import { createSetting } from "./useSetting";
import { useShortcuts } from "./useShortcuts";
import { useTheme } from "./useTheme";
import { Viewport } from "./Viewport";
import { Welcome } from "./Welcome";
import "./shell.css";

interface Props {
  store: ModelStore;
  client?: RuntimeClient;
  /** Mesh files of the project; read with the client. */
  files?: MeshFiles;
  /** Download a file; the default downloads it in the browser. */
  download?: (name: string, data: string | Blob) => void;
  /**
   * The save dialog of the system; the default is that of the browser, if it
   * has one (Chrome, Edge), else the files are downloaded. So are they if the
   * browser refuses the dialog.
   */
  savePicker?: SavePicker;
  /** Reports a newer deployment of the app (see updates.ts). */
  updates?: UpdateWatcher;
  /** Reload the page; the default reloads the browser window. */
  reload?: () => void;
  /** Fetch the list and the files of the samples; the default is the browser's. */
  fetchSample?: typeof fetch;
  /** Keeps the session in the browser, so that a reload restores it. */
  session?: SessionStorage;
}

/** The fit of the parameters of a material in Python, with a runtime. */
const fitterOf = (client?: RuntimeClient): FitMaterial | undefined =>
  client &&
  ((material, measurements, fitted, relative) =>
    client.fitMaterial(material, measurements, fitted, relative));

function downloadFile(name: string, data: string | Blob) {
  const url = URL.createObjectURL(
    typeof data === "string"
      ? new Blob([data], { type: mediaType(name) })
      : data,
  );
  const link = Object.assign(document.createElement("a"), {
    href: url,
    download: name,
  });
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Where *Save project* saves: into the file of its last save, in the save
 * dialog, or as a download.
 */
export function saveHint(into: string | undefined, dialog: boolean): string {
  if (into) return `To ${into}, the file of the last save`;
  const format = "as project file or archive";
  return dialog ? `In the save dialog, ${format}` : `As a download, ${format}`;
}

/** The windows in which the browser and the properties are drawers. */
export const NARROW = "(max-width: 1000px)";

/** The browser of a wide window is shown, a setting of the browser. */
export const BROWSER = createSetting("browser", true);

/**
 * The windows of the compact layout: phones, and short windows. The commands of the
 * ribbon open on a tap of their tab, the command line by a button of the history bar.
 */
export const COMPACT = "(max-width: 600px), (max-height: 500px)";

/**
 * The app: it composes the state of its concerns (the project, the run and
 * the results, the selection, the exports, the dialogs, the agent bridge and the
 * shortcuts) and its layout.
 */
export function App({
  store,
  client,
  files: given,
  download = downloadFile,
  savePicker,
  updates,
  reload = () => window.location.reload(),
  fetchSample,
  session,
}: Props) {
  useStore(store);
  const samples = useSamples(fetchSample);
  const [files] = useState(() => given ?? new MeshFiles());
  useMeshFiles(files);
  const runtime = useRuntime(client);
  useCapabilities(store, runtime);
  const [jobs] = useState(() => client && new JobRunner(client));
  // the force-stretch curves of the hyperelastic materials, evaluated once
  const [curves] = useState(
    () =>
      client &&
      new CurvesCache((m, options) => client.materialCurves(m, options)),
  );
  // and their fit on the measurements of the project
  const [fitMaterial] = useState(() => fitterOf(client));
  const [workspace, setWorkspace] = useState<Workspace>("model");
  // the compact layout of phones and short windows
  const compact = useMedia(COMPACT);
  // the cut of the view in both workspaces, not of the project
  const [cut, setCut] = useState<Cut>();
  const results = useResults({ store, jobs, workspace, compact, cut });
  const { run } = results;
  const dialogs = useDialogs();
  // every file is saved with the save dialog of the system where there is one and
  // the browser allows it, else downloaded
  const saving = useSaver({
    picker: savePicker,
    download,
    // after the render, when `project` below is there
    onRefused: () => project.setError(REFUSED),
  });
  const { save } = saving;
  const scripts = useScripts(store.commands, files);
  const project = useProject({
    store,
    files,
    scripts,
    client,
    jobs,
    session,
    save,
    fetchSample,
    // after the render, when `selection` below is there
    onReset: () => {
      selection.reset();
      scripts.reset();
      // the cut of the view is of the model before
      setCut(undefined);
    },
    onImport: dialogs.importMesh,
    onCreate: dialogs.setCreating,
    onParameters: (name) =>
      dialogs.setParameters({ project: name, opening: true }),
  });
  const { fileName, modified } = project;
  // the results of a file, shown in the Results workspace
  const resultsFile = useResultsFile({
    results,
    onShown: () => setWorkspace("results"),
    onError: project.failed("The results could not be imported."),
  });
  const selection = useSelection(store, workspace, project.setError);
  const { selected, select } = selection;
  const theme = useTheme();
  const exports = useExports({
    store,
    files,
    client,
    runtime,
    results,
    project,
    workspace,
    setWorkspace,
    borrowTheme: theme.borrow,
    save,
  });
  // the meshes of scripts with the parameters of the model, made in the worker
  //, and the scripts of materials run once, after the parameters of
  // an opened project are set
  useEffect(() => {
    if (dialogs.parameters?.opening) return;
    makeMeshes(store.commands, files);
    inspectMaterials(store.commands, files);
    // the CSV files of the measurements, read with their commands (ADR 0029)
    inspectMeasurements(store.commands, files);
    // the CSV files of the tables of the ramps of steps
    inspectTables(store.commands, files);
  }, [store.commands, files, files.revision, dialogs.parameters]);
  // notes that no rule of the command list gives; those of the symmetry planes, the
  // curves and the reversed cells do not block Solve
  const meshNotes = fileNotes(store.commands, files);
  // the reads of the tables of the steps block Solve, like the mesh files
  for (const [name, messages] of tableNotes(store.commands, files))
    meshNotes.set(name, [...(meshNotes.get(name) ?? []), ...messages]);
  const faceNotes = faceSetNotes(store.commands, files);
  const cellNotes = formulationNotes(store.commands, files);
  const surfaceNotes = contactNotes(store.commands, files);
  const orientations = orientationNotes(store.commands, files);
  // the files of the measurements (ADR 0029) are notes that do not block Solve
  const notes = new Map([
    ...meshNotes,
    ...measurementNotes(store.commands, files),
    ...faceNotes,
    ...cellNotes,
    ...surfaceNotes,
  ]);
  const add = (name: string, messages: readonly string[]) =>
    notes.set(name, [...(notes.get(name) ?? []), ...messages]);
  for (const [name, messages] of orientations.issues) add(name, messages);
  for (const [name, messages] of orientations.notes) add(name, messages);
  for (const note of modelNotes(store.resolved)) add(note.name, [note.message]);
  for (const command of store.commands)
    if (hasFile(command) && scripts.edited.includes(fileOf(command)))
      add(command.name, [
        `The changes of '${fileOf(command)}' in the script editor are not saved.`,
      ]);
  const [tab, setTab] = useState("mesh");
  // narrow windows show the browser and the properties as drawers
  const narrow = useMedia(NARROW);
  const drawer = useDrawer(narrow);
  // the browser of a wide window can be hidden, a setting of the browser;
  // the drawer of a narrow window starts closed whatever it is
  const [browserShown, toggleBrowserShown] = BROWSER.use();
  const toggleBrowser = () =>
    narrow ? drawer.setOpen(!drawer.open) : toggleBrowserShown();
  // dark or light, a setting of the browser
  // the script view replaces the viewport while its ribbon tab is open
  const scriptShown = workspace === "model" && tab === "script";
  const editScript = (name: string) => {
    scripts.show(name);
    setWorkspace("model");
    setTab("script");
    // the sheet of a phone covers the editor
    if (compact) selection.closeInspector();
  };
  const createScript = (command: ScriptCommand) => {
    const text = scriptTemplate(command, store.commands);
    void project.writeFile(command.file, new TextEncoder().encode(text));
    editScript(command.file);
  };
  const [dragging, setDragging] = useState(false);
  // the nodes of the meshes in both workspaces
  const [showNodes, setShowNodes] = useState(false);
  const [update, setUpdate] = useState<"available" | "dismissed">();
  const fileInput = useRef<HTMLInputElement>(null);
  const openFile = () => fileInput.current?.click();

  // a newer deployment of the app is offered once
  useEffect(() => updates?.(() => setUpdate("available")), [updates]);

  const openSample = async (sample: Sample) => {
    await project.openSample(sample);
    dialogs.setSamplesOpen(false);
  };

  // a click in the browser in the Results workspace: a job with results
  // shows them, another object its properties in the Model workspace
  const selectInBrowser = (id: string | undefined) => {
    select(id);
    if (workspace !== "results" || id === undefined) return;
    if (!results.showJob(id)) setWorkspace("model");
  };

  const blocker = solveBlocker({
    commands: store.commands,
    // issues of the model that need the cells of the meshes
    issues:
      store.issues.length +
      faceNotes.size +
      cellNotes.size +
      surfaceNotes.size +
      orientations.issues.size,
    notes: meshNotes.size,
    runtime: runtime.state,
  });
  // Solve this job, in the browser and the properties
  const solveJob: SolveJob = {
    blocker:
      blocker ?? (run.state === "running" ? "Jobs are running." : undefined),
    onSolve: (job) => void results.solve(job),
  };

  // the agent bridge of felupe-studio serve --agent
  const [agentAvailable] = useState(() => Boolean(client?.local) && hasAgent());
  const agent = useAppAgent({
    store,
    files,
    client,
    jobs,
    notes,
    modified,
    samples: () => samples.loaded,
    openSample,
    writeFile: project.writeFile,
    blocker,
    results,
    selection,
    workspace,
    setWorkspace,
    picture: exports.picture,
  });

  const object =
    workspace === "model" && store.commands.some((c) => c.name === selected)
      ? selected
      : undefined;
  useShortcuts({
    object,
    visible: object !== undefined && selection.visible(object),
    selected: selected !== undefined,
    drawer: drawer.open,
    results: workspace === "results",
    canSolve: !blocker && run.state !== "running",
    save: () => void project.save(),
    saveAs: () => dialogs.setSavingAs(true),
    solve: () => void results.solve(),
    open: openFile,
    undo: () => store.undo(),
    redo: () => store.redo(),
    help: () => dialogs.setHelp("shortcuts"),
    commandLine: focusCommandLine,
    remove: selection.remove,
    rename: selection.rename,
    duplicate: selection.duplicate,
    toggleVisible: selection.toggleVisible,
    closeDrawer: () => drawer.setOpen(false),
    toggleBrowser,
    deselect: () => select(undefined),
    moveSubstep: results.moveSubstep,
    play: () => results.player.toggle(),
  });

  return (
    <div
      class={["shell", compact && "compact", dragging && "dragging"]
        .filter(Boolean)
        .join(" ")}
      onDragOver={(event) => {
        if (!event.dataTransfer?.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void project.openFiles([...(event.dataTransfer?.files ?? [])]);
      }}
    >
      <Header
        store={store}
        fileName={fileName}
        modified={modified}
        onNew={project.requestNew}
        onOpen={openFile}
        onSamples={
          samples.list.length ? () => dialogs.setSamplesOpen(true) : undefined
        }
        onSave={() => void project.save()}
        saveHint={saveHint(project.savesInto, saving.dialog)}
        onSaveAs={() => dialogs.setSavingAs(true)}
        onImportResults={resultsFile.choose}
        // a new name without saving: the next save and the exports take it
        onRename={project.rename}
        onShortcuts={() => dialogs.setHelp("shortcuts")}
        onAbout={() => dialogs.setHelp("about")}
        agent={
          agentAvailable
            ? {
                connected: agent.state.state === "connected",
                onConnect: agent.connect,
                onDisconnect: agent.disconnect,
              }
            : undefined
        }
        browserOpen={narrow ? drawer.open : browserShown}
        onBrowser={toggleBrowser}
        exports={exports.exports}
        theme={{ choice: theme.choice, onChoose: theme.choose }}
        compact={compact}
        solve={{
          blocker,
          running: run.state === "running",
          jobs: store.resolved
            .filter((c) => c.command === "job.add")
            .map((c) => ({
              name: c.name,
              ...runsOf(store.resolved, c.name, results.kept),
            })),
          onSolve: (job) => void results.solve(job),
          onCancel: () => jobs?.cancel(),
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="open-file"
        onChange={(event) => {
          const input = event.currentTarget;
          const list = [...(input.files ?? [])];
          input.value = "";
          void project.openFiles(list);
        }}
      />
      <input
        type="file"
        accept=".xdmf,.h5,.zip"
        multiple
        hidden
        data-testid="import-results"
        {...resultsFile.input}
      />
      {update === "available" && (
        <UpdateBanner
          project={store.commands.length > 0}
          onReload={() => reload()}
          onDismiss={() => setUpdate("dismissed")}
        />
      )}
      {exports.reporting && (
        <ReportBanner
          done={exports.reporting.done}
          total={exports.reporting.total}
          onCancel={exports.stopReport}
        />
      )}
      {project.error && (
        <ErrorBanner
          banner={project.error}
          onDismiss={() => project.setError(undefined)}
        />
      )}
      <Ribbon
        store={store}
        workspace={workspace}
        tab={tab}
        compact={compact}
        onWorkspace={setWorkspace}
        onTab={setTab}
        onCreate={(item) =>
          item.type === "mesh.import"
            ? dialogs.importMesh()
            : dialogs.setCreating(item)
        }
        script={
          <p class="ribbon-note muted">
            {scripts.shown === undefined
              ? "The exported FElupe script of the model, updated with every change. Select an object to highlight its lines, or click a line to select its object."
              : "A Python script of the project. Save runs it, and its meshes and materials are made again."}
          </p>
        }
        results={
          <ResultsRibbon
            store={store}
            results={results}
            theme={theme.theme}
            compact={compact}
            onImport={resultsFile.choose}
          />
        }
      />
      <div
        class={[
          "body",
          selection.showInspector && "inspecting",
          drawer.open && "browser-open",
          drawer.way !== undefined && "swiping",
          !narrow && !browserShown && "browser-hidden",
        ]
          .filter(Boolean)
          .join(" ")}
        style={
          drawer.way === undefined
            ? undefined
            : { "--drawer-way": `${drawer.way}px` }
        }
      >
        <Sidebar
          store={store}
          notes={notes}
          selected={selected}
          hidden={selection.eyes}
          hiddenGroups={selection.hiddenGroups}
          onToggleGroup={selection.toggleGroup}
          onSelect={(id) => {
            selectInBrowser(id);
            // the properties replace the browser drawer
            if (narrow) drawer.setOpen(false);
          }}
          onClose={narrow ? () => drawer.setOpen(false) : undefined}
          swipe={drawer.closeSwipe}
          onToggleVisible={selection.toggleVisible}
          menuItems={(name) =>
            name.startsWith("group:")
              ? groupMenu(selection, name)
              : objectMenu(store, selection, name, {
                  exportBlocker: exports.meshBlocker,
                  onExportMesh: dialogs.setExportingMesh,
                  onParameters: () =>
                    dialogs.setParameters({
                      project: fileName,
                      opening: false,
                    }),
                  solve: solveJob,
                })
          }
        />
        <div class="views" {...drawer.openSwipe}>
          <ScriptPane
            store={store}
            client={client}
            runtime={runtime}
            active={scriptShown}
            selected={selected}
            onSelect={select}
            onDownload={exports.scriptExport}
            files={files}
            scripts={scripts}
            onSaveScript={project.saveScript}
            onDownloadScript={(name, text) =>
              void save(
                { name, kind: "project" },
                () => new Blob([text], { type: "text/x-python" }),
              ).catch(project.failed("The script could not be saved."))
            }
          />
          <Viewport
            store={store}
            files={files}
            hidden={selection.hidden}
            selected={selected}
            active={workspace === "model" && !scriptShown}
            capture={exports.captureModel}
            showNodes={showNodes}
            onShowNodes={setShowNodes}
            cut={cut}
            onCut={setCut}
            onSelect={select}
            theme={theme.theme}
            onImportMesh={() => dialogs.importMesh()}
            empty={
              store.commands.length === 0 ? (
                <Welcome
                  onImportMesh={() => dialogs.importMesh()}
                  onOpen={openFile}
                  onOpenSample={openSample}
                  samples={samples.list}
                  local={client?.local}
                />
              ) : undefined
            }
            onCreatePointSet={(preset) =>
              dialogs.create("pointset.add", preset)
            }
            onCreateFaceSet={(preset) => dialogs.create("faceset.add", preset)}
            onCreateControlPoint={(preset) =>
              dialogs.create("point.add", preset)
            }
          />
          <ResultsPane
            client={client}
            jobs={jobs}
            results={results}
            active={workspace === "results"}
            capture={exports.captureResults}
            showNodes={showNodes}
            onShowNodes={setShowNodes}
            saveFile={exports.saveFile}
            theme={theme.theme}
            compact={compact}
            cut={cut}
            onCut={setCut}
          />
          <JobPanel
            run={run}
            store={store}
            onDismiss={() => jobs?.dismiss()}
            onShowResults={
              workspace === "results"
                ? undefined
                : () => {
                    setWorkspace("results");
                    jobs?.dismiss();
                  }
            }
            onShowLive={
              workspace === "results" || !results.liveOn
                ? undefined
                : () => setWorkspace("results")
            }
          />
        </div>
        {selection.showInspector && (
          <Inspector
            store={store}
            files={files}
            notes={notes}
            selected={selected}
            onSelect={select}
            onClose={selection.closeInspector}
            onEditScript={editScript}
            onCreateScript={createScript}
            solveJob={solveJob}
            curves={curves}
            fitMaterial={fitMaterial}
          />
        )}
      </div>
      <Footer
        store={store}
        runtime={runtime}
        kept={project.kept}
        compact={compact}
        onRuntimeDetails={() => dialogs.setHelp("about")}
        agent={
          agentAvailable
            ? { state: agent.state, onDisconnect: agent.disconnect }
            : undefined
        }
        selected={selected}
        onSelect={select}
        onOpen={(type) =>
          type === "mesh.import" ? dialogs.importMesh() : dialogs.create(type)
        }
      />
      <Dialogs
        dialogs={dialogs}
        store={store}
        files={files}
        client={client}
        runtime={runtime}
        project={project}
        exports={exports}
        saveDialog={saving.dialog}
        onCreateScript={createScript}
        script={agent.script}
        samples={samples.list}
        onOpenSample={openSample}
        onSelect={select}
      />
    </div>
  );
}
