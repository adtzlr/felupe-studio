import type { ModelStore } from "../core/store";
import type { TreeNode } from "../core/tree";
import { Browser } from "./Browser";
import type { MenuItem } from "./Menu";
import type { useDrawer } from "./useDrawer";

interface Props {
  store: ModelStore;
  /** Messages about the mesh files, by object name. */
  notes: Map<string, string[]>;
  selected?: string;
  hidden: ReadonlySet<string>;
  /** The hidden groups of the tree. */
  hiddenGroups: ReadonlySet<string>;
  onToggleGroup: (id: string) => void;
  onSelect: (id: string | undefined) => void;
  onToggleVisible: (id: string) => void;
  /** The items of the context menu of an object. */
  menuItems?: (id: string) => MenuItem[];
  /** Close the browser where it is a drawer (narrow windows). */
  onClose?: () => void;
  /** The handlers of the swipe that closes the drawer. */
  swipe?: ReturnType<typeof useDrawer>["closeSwipe"];
}

/** The tree with the notes added to the issues of their objects. */
function withNotes(
  nodes: TreeNode[],
  notes: Map<string, string[]>,
): TreeNode[] {
  if (notes.size === 0) return nodes;
  return nodes.map((node) => ({
    ...node,
    issues:
      node.kind === "group"
        ? node.issues
        : [...node.issues, ...(notes.get(node.id) ?? [])],
    children: withNotes(node.children, notes),
  }));
}

export function Sidebar({
  store,
  notes,
  selected,
  hidden,
  hiddenGroups,
  onToggleGroup,
  onSelect,
  onToggleVisible,
  menuItems,
  onClose,
  swipe,
}: Props) {
  const empty = store.commands.length === 0;
  return (
    <aside class="sidebar" id="browser" {...swipe}>
      <nav class="panel browser" aria-label="Model browser">
        <div class="panel-head">
          <h2 class="panel-title">Browser</h2>
          {onClose && (
            <button
              type="button"
              class="icon-button drawer-close"
              aria-label="Close the browser"
              title="Close the browser (Esc)"
              onClick={onClose}
            >
              ×
            </button>
          )}
        </div>
        {empty ? (
          <p class="muted empty-model">
            No model yet. Import a mesh or open a project or sample to list its
            objects here.
          </p>
        ) : (
          <Browser
            nodes={withNotes(store.tree, notes)}
            selected={selected}
            hidden={hidden}
            hiddenGroups={hiddenGroups}
            onToggleGroup={onToggleGroup}
            onSelect={onSelect}
            onToggleVisible={onToggleVisible}
            menuItems={menuItems}
          />
        )}
      </nav>
    </aside>
  );
}
