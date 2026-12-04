// The parts of the toolbars of the views of both workspaces (#530): Fit, a menu of
// the views onto the planes of the axes, a menu of the settings of the camera, and
// the toggles of the parts of a view as icons, with their names as accessible names
// and in their tooltips.
import { ariaKeys, hint, withHint } from "../core/shortcuts";
import { VIEWS, type Viewer } from "../viewer/viewer";
import { Icon, type IconName } from "./icons";
import { Menu, type MenuSection } from "./Menu";

type ViewerRef = { current: Viewer | null };

/** A chevron after the icon of a menu of the toolbar. */
const caret = (
  <span class="toolbar-caret" aria-hidden="true">
    <Icon name="chevronDown" size={10} />
  </span>
);

/** Fit the model into the view (F). */
export function FitButton({ viewer }: { viewer: ViewerRef }) {
  return (
    <button
      type="button"
      aria-label="Fit"
      title={withHint("Fit the model into the view", "fit")}
      onClick={() => viewer.current?.fit()}
    >
      <Icon name="fit" />
    </button>
  );
}

/** The default view and the views onto the planes of the axes (1 to 4). */
export function ViewsMenu({ viewer }: { viewer: ViewerRef }) {
  return (
    <Menu
      kind="toolbar"
      label="Views"
      title={`The default view and the views onto the planes of the axes (${hint("view-iso")} to ${hint("view-yz")})`}
      button={
        <>
          <Icon name="axes" />
          {caret}
        </>
      }
      sections={[
        {
          items: VIEWS.map((view) => ({
            id: view.id,
            label: view.title,
            shortcut: {
              text: hint(view.shortcut),
              aria: ariaKeys(view.shortcut),
            },
            onSelect: () => viewer.current?.setView(view.id),
          })),
        },
      ]}
    />
  );
}

/** A setting of the camera: its name, what it does, its state and its switch. */
export interface CameraSetting {
  id: string;
  label: string;
  hint: string;
  on: boolean;
  toggle: () => void;
}

/**
 * The settings of the camera that are used less often, e.g. Perspective, and more
 * sections, e.g. the axis of the turntable (#585).
 */
export function CameraMenu({
  settings,
  more = [],
}: {
  settings: CameraSetting[];
  more?: MenuSection[];
}) {
  return (
    <Menu
      kind="toolbar"
      label="Camera"
      title={`Settings of the camera: ${settings.map((s) => s.label).join(", ")}`}
      hints
      button={
        <>
          <Icon name="camera" />
          {caret}
        </>
      }
      sections={[
        {
          items: settings.map((setting) => ({
            id: setting.id,
            label: setting.label,
            hint: setting.hint,
            toggle: true,
            checked: setting.on,
            onSelect: setting.toggle,
          })),
        },
        ...more,
      ]}
    />
  );
}

/** A toggle of a part of the view as an icon, e.g. Edges. */
export function ToggleButton({
  label,
  icon,
  title,
  pressed,
  onToggle,
}: {
  label: string;
  icon: IconName;
  title: string;
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      onClick={onToggle}
    >
      <Icon name={icon} />
    </button>
  );
}
