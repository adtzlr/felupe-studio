import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { APP_NAME, BRAND, LINKS } from "../app";
import { projectNameProblem, stemOf, suffixOf } from "../core/files";
import { ariaKeys, hint, withHint } from "../core/shortcuts";
import type { ModelStore } from "../core/store";
import { THEME_CHOICES, type ThemeChoice } from "../core/theme";
import { Icon, type IconName } from "./icons";
import { Menu, type MenuItem, type MenuSection } from "./Menu";

/** An export of the project: the script, the results or a picture. */
export type ExportItem = MenuItem;

interface Props {
  store: ModelStore;
  fileName: string;
  modified: boolean;
  onNew: () => void;
  onOpen: () => void;
  /** Open the dialog of the samples; without it, the app has no samples (#279). */
  onSamples?: () => void;
  /**
   * Import the results of a job of an XDMF file exported before (#414); none
   * without Python.
   */
  onImportResults?: () => void;
  onSave: () => void;
  /** Where *Save project* saves (#439); the default names the formats only. */
  saveHint?: string;
  onSaveAs: () => void;
  /** Rename the project: the new file name with the suffix of its format (#205). */
  onRename: (fileName: string) => void;
  onShortcuts: () => void;
  onAbout: () => void;
  /** The agent bridge of `felupe-studio serve --agent` (#258), if the page has it. */
  agent?: {
    connected: boolean;
    onConnect: () => void;
    onDisconnect: () => void;
  };
  /**
   * The browser is shown: in a narrow window as a drawer (#131), else as a column
   * that can be hidden (#579); and its toggle, the logo.
   */
  browserOpen: boolean;
  onBrowser: () => void;
  exports: ExportItem[];
  /** The chosen theme (#375), and a new choice. */
  theme: { choice: ThemeChoice; onChoose: (choice: ThemeChoice) => void };
  /**
   * The compact layout of a phone (#378): *Help* and the theme are sections of the
   * menu *File* instead of menus of their own (#533).
   */
  compact?: boolean;
  solve: {
    /** Why the jobs cannot be run, if so. */
    blocker?: string;
    running: boolean;
    /**
     * The jobs of the model, each with the jobs that run for it: its chain of
     * starts and itself (#574), up to the job whose end state the runtime kept
     * from a run before (`kept`, #576).
     */
    jobs: readonly { name: string; runs: readonly string[]; kept?: string }[];
    /** Solve all jobs, or a job with the jobs that it starts from (#574). */
    onSolve: (job?: string) => void;
    onCancel: () => void;
  };
}

/**
 * The field to rename the project (#205): Enter or leaving the field renames,
 * Escape cancels; the suffix (the format) stays. An invalid name is not taken.
 */
function RenameField({
  fileName,
  onDone,
  onRename,
}: {
  fileName: string;
  onDone: () => void;
  onRename: (fileName: string) => void;
}) {
  const [stem, setStem] = useState(stemOf(fileName));
  const input = useRef<HTMLInputElement>(null);
  // finished once: by Enter or Escape, not again by the blur of the removed field
  const done = useRef(false);
  const suffix = suffixOf(fileName);
  const problem = projectNameProblem(stem);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (rename: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = stem.trim();
    if (rename && !problem && `${name}${suffix}` !== fileName) {
      onRename(`${name}${suffix}`);
    }
    onDone();
  };
  return (
    <form
      class="project-rename"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) finish(true);
      }}
    >
      <input
        ref={input}
        type="text"
        aria-label="Project name"
        value={stem}
        autocomplete="off"
        spellcheck={false}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? "project-name-problem" : undefined}
        onInput={(event) => setStem(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }}
        // leaving the field renames, an invalid name keeps the old one
        onBlur={() => finish(true)}
      />
      <span class="muted">{suffix}</span>
      {problem && (
        <small id="project-name-problem" class="field-error" role="alert">
          {problem}
        </small>
      )}
    </form>
  );
}

/** The name of the project, a button that turns into a field to rename it. */
function ProjectName({
  fileName,
  modified,
  editing,
  onEditing,
  onRename,
}: {
  fileName: string;
  modified: boolean;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onRename: (fileName: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  // back to the name after renaming, unless the focus went elsewhere
  useEffect(() => {
    if (editing || !restore.current) return;
    restore.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) button.current?.focus();
  }, [editing]);
  if (editing) {
    return (
      <RenameField
        fileName={fileName}
        onRename={onRename}
        onDone={() => {
          restore.current = true;
          onEditing(false);
        }}
      />
    );
  }
  return (
    <button
      ref={button}
      type="button"
      class="project-name"
      title="Rename the project"
      onClick={() => onEditing(true)}
    >
      {fileName}
      {modified && <span aria-label="modified"> •</span>}
    </button>
  );
}

/**
 * The logo and the name of the brand (ADR 0020). The logo shows or hides the
 * browser of the model (#579), also its drawer in a narrow window (#131); the
 * version is in *Help ▸ About*.
 */
function BrandMark({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <span class="brand">
      <button
        type="button"
        class="icon-button brand-toggle"
        aria-label="Browser"
        aria-controls="browser"
        aria-expanded={open}
        aria-keyshortcuts={ariaKeys("browser")}
        title={withHint(
          `${open ? "Hide" : "Show"} the browser of the model`,
          "browser",
        )}
        onClick={onToggle}
      >
        <img
          class="brand-logo"
          src={BRAND.logo}
          alt=""
          width={20}
          height={20}
        />
      </button>
      <span class="brand-name">{APP_NAME}</span>
    </span>
  );
}

const THEME_ICONS: Record<ThemeChoice, IconName> = {
  dark: "themeDark",
  light: "themeLight",
  system: "themeSystem",
};

/** The choices of the theme (#375): Dark, Light or System, one of them chosen. */
function themeItems({ choice, onChoose }: Props["theme"]): MenuItem[] {
  return THEME_CHOICES.map((c) => ({
    id: c.id,
    label: c.label,
    hint: c.hint,
    checked: c.id === choice,
    onSelect: () => onChoose(c.id),
  }));
}

/**
 * The hint of a job in the menu of *Solve*: the jobs that run with it (#574), and
 * the job whose kept end state it starts from (#576), which does not run again.
 */
export function solveHint(
  name: string,
  runs: readonly string[],
  kept?: string,
): string {
  const others = runs.filter((r) => r !== name).join(", ");
  if (kept !== undefined)
    return others
      ? `With ${others}, from the kept end of ${kept}`
      : `From the kept end of ${kept}`;
  return others
    ? `With ${others}, which it starts from`
    : "From the undeformed model";
}

/** The menu of the theme (#375), with the icon of the choice. */
/**
 * The menu of *Solve* (#574): all jobs, or one job with the jobs that it starts
 * from, e.g. *Solve shear* with *with assembly* below it.
 */
function SolveMenu({ solve }: { solve: Props["solve"] }) {
  if (solve.jobs.length < 2) return null;
  const blocker = solve.blocker ? { blocker: solve.blocker } : {};
  const one = solve.jobs.map(({ name, runs, kept }) => ({
    id: `solve-${name}`,
    label: `Solve ${name}`,
    hint: solveHint(name, runs, kept),
    ...blocker,
    onSelect: () => solve.onSolve(name),
  }));
  return (
    <Menu
      kind="icon"
      label="Solve a job"
      class="solve-menu"
      button={<Icon name="chevronDown" size={12} />}
      title="Solve all jobs or one job"
      sections={[
        {
          items: [
            {
              id: "solve-all",
              label: "Solve all jobs",
              shortcut: { text: hint("solve"), aria: ariaKeys("solve") },
              ...blocker,
              onSelect: () => solve.onSolve(),
            },
          ],
        },
        { label: "One job", items: one },
      ]}
      hints
      end
    />
  );
}

function ThemeMenu(theme: Props["theme"]) {
  const chosen = THEME_CHOICES.find((c) => c.id === theme.choice);
  return (
    <Menu
      kind="icon"
      label="Theme"
      button={<Icon name={THEME_ICONS[theme.choice]} />}
      title={`Theme: ${chosen?.label ?? theme.choice}`}
      sections={[{ items: themeItems(theme) }]}
      hints
      end
    />
  );
}

/**
 * The sections of the menu *Help*: the guide, the reference and the shortcuts, the
 * agent bridge of `felupe-studio serve --agent` (#258), an issue and *About*.
 */
function helpSections({
  onShortcuts,
  onAbout,
  agent,
}: Pick<Props, "onShortcuts" | "onAbout" | "agent">): MenuSection[] {
  return [
    {
      items: [
        { id: "guide", label: "User guide", href: LINKS.guide },
        // a brand may have no command reference (ADR 0020)
        ...(LINKS.reference
          ? [
              {
                id: "reference",
                label: "Command reference",
                href: LINKS.reference,
              },
            ]
          : []),
        {
          id: "shortcuts",
          label: "Keyboard shortcuts",
          shortcut: { text: hint("help"), aria: ariaKeys("help") },
          onSelect: onShortcuts,
        },
      ],
    },
    ...(agent
      ? [
          {
            items: [
              agent.connected
                ? {
                    id: "agent",
                    label: "Disconnect the agent",
                    onSelect: agent.onDisconnect,
                  }
                : {
                    id: "agent",
                    label: "Connect an agent",
                    onSelect: agent.onConnect,
                  },
            ],
          },
        ]
      : []),
    {
      items: [
        { id: "issue", label: "Report an issue", href: LINKS.issues },
        { id: "about", label: `About ${APP_NAME}`, onSelect: onAbout },
      ],
    },
  ];
}

/**
 * The items of the File menu that open something: a new project, a project file,
 * the samples (#279) and the results of a file (#414).
 */
function openItems({
  onNew,
  onOpen,
  onSamples,
  onImportResults,
  running,
}: Pick<Props, "onNew" | "onOpen" | "onSamples" | "onImportResults"> & {
  running: boolean;
}): MenuItem[] {
  return [
    { id: "new", label: "New project", onSelect: onNew },
    {
      id: "open",
      label: "Open project…",
      hint: "A project file with its mesh files, a project archive, or mesh files to import",
      shortcut: { text: hint("open"), aria: ariaKeys("open") },
      onSelect: onOpen,
    },
    // not in an app without samples (#279, #350)
    ...(onSamples
      ? [{ id: "samples", label: "Samples…", onSelect: onSamples }]
      : []),
    ...(onImportResults
      ? [
          {
            id: "import-results",
            label: "Import results…",
            hint: "The results of a job of an XDMF file exported before, whatever model is loaded",
            blocker: running ? "Wait until the jobs have run." : undefined,
            onSelect: onImportResults,
          },
        ]
      : []),
  ];
}

export function Header({
  store,
  fileName,
  modified,
  onNew,
  onOpen,
  onSamples,
  onImportResults,
  onSave,
  saveHint,
  onSaveAs,
  onRename,
  onShortcuts,
  onAbout,
  agent,
  browserOpen,
  onBrowser,
  exports,
  theme,
  compact = false,
  solve,
}: Props) {
  const [renaming, setRenaming] = useState(false);
  const help = helpSections({ onShortcuts, onAbout, agent });
  return (
    <header class="header">
      <div class="header-group">
        <BrandMark open={browserOpen} onToggle={onBrowser} />
        <div class="menubar">
          <Menu
            kind="text"
            label="File"
            button="File"
            sections={[
              {
                items: openItems({
                  onNew,
                  onOpen,
                  onSamples,
                  onImportResults,
                  running: solve.running,
                }),
              },
              {
                items: [
                  {
                    id: "save",
                    label: "Save project",
                    hint:
                      saveHint ?? "In its format: a project file or an archive",
                    shortcut: { text: hint("save"), aria: ariaKeys("save") },
                    onSelect: onSave,
                  },
                  {
                    id: "save-as",
                    label: "Save project as…",
                    hint: "With another name, as a project file or an archive with the mesh files",
                    shortcut: {
                      text: hint("save-as"),
                      aria: ariaKeys("save-as"),
                    },
                    onSelect: onSaveAs,
                  },
                  {
                    id: "rename",
                    label: "Rename project…",
                    hint: "The name of the next save and of the exports, without saving",
                    // after the menu has closed and given back the focus
                    onSelect: () => setTimeout(() => setRenaming(true)),
                  },
                ],
              },
              { label: "Export", items: exports },
              // a phone has one menu in its header (#533): Help and the theme are
              // its last sections, with their headings
              ...(compact
                ? [
                    { ...help[0], label: "Help" },
                    ...help.slice(1),
                    { label: "Theme", items: themeItems(theme) },
                  ]
                : []),
            ]}
          />
          {/* the menu Help of the desktop */}
          {!compact && (
            <Menu kind="text" label="Help" button="Help" sections={help} />
          )}
        </div>
        <span class="header-separator" aria-hidden="true" />
        {/* Open and Export are also in File, and leave the header of a phone (#378) */}
        <button
          type="button"
          class="icon-button header-open"
          aria-label="Open project"
          title={withHint(
            "Open a project file with its mesh files, a project archive, or mesh files to import",
            "open",
          )}
          onClick={onOpen}
        >
          <Icon name="open" />
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="Save project"
          title={withHint("Save project", "save")}
          onClick={onSave}
        >
          <Icon name="save" />
        </button>
        <Menu
          kind="icon"
          label="Export"
          button={<Icon name="export" />}
          title="Export the script, the results or a picture"
          sections={[{ items: exports }]}
          hints
          class="header-export"
        />
        {/* Undo and Redo are also in the history bar, the only ones of a compact
            layout (#378) */}
        <button
          type="button"
          class="icon-button header-undo"
          aria-label="Undo"
          title={withHint("Undo", "undo")}
          disabled={!store.canUndo}
          onClick={() => store.undo()}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          class="icon-button header-undo"
          aria-label="Redo"
          title={withHint("Redo", "redo")}
          disabled={!store.canRedo}
          onClick={() => store.redo()}
        >
          <Icon name="redo" />
        </button>
      </div>
      <ProjectName
        fileName={fileName}
        modified={modified}
        editing={renaming}
        onEditing={setRenaming}
        onRename={onRename}
      />
      <div class="header-group">
        {!compact && <ThemeMenu {...theme} />}
        {solve.running ? (
          <button type="button" class="button" onClick={solve.onCancel}>
            <Icon name="stop" size={12} />
            Cancel
          </button>
        ) : (
          <div class={solve.blocker ? "split-button blocked" : "split-button"}>
            <button
              type="button"
              class="button primary"
              aria-disabled={solve.blocker ? true : undefined}
              aria-describedby={solve.blocker ? "solve-blocker" : undefined}
              title={
                solve.blocker ?? withHint("Run the jobs of the model", "solve")
              }
              onClick={() => !solve.blocker && solve.onSolve()}
            >
              <Icon name="play" size={12} />
              Solve
            </button>
            <SolveMenu solve={solve} />
            {solve.blocker && (
              <span id="solve-blocker" hidden>
                {solve.blocker}
              </span>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
