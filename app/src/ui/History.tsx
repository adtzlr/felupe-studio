// History bar: the command list in order. A click selects the object; undo and redo
// step through the changes. The bar also holds the status at its right end (#527);
// in a compact layout, the list is a sheet over the view, opened from a button.
import type { ComponentChildren } from "preact";
import { withHint } from "../core/shortcuts";
import { useEffect, useState } from "preact/hooks";
import type { ModelStore } from "../core/store";
import { KINDS } from "../core/validate";
import { Icon, type IconName } from "./icons";
import { useScrollEdges } from "./useScrollEdges";

interface Props {
  store: ModelStore;
  selected?: string;
  onSelect: (name: string) => void;
  /** Buttons after Undo and Redo, e.g. of the command line (#378, #527). */
  tools?: ComponentChildren;
  /** The status, at the right end of the bar (#527). */
  status?: ComponentChildren;
  /**
   * The compact layout of phones and short windows (#527): the list is a sheet
   * behind a button, as its chips are small for a finger and repeat the tree.
   */
  compact?: boolean;
}

/** The commands in their order, as chips that select their objects. */
function Items({
  store,
  selected,
  onSelect,
}: Pick<Props, "store" | "selected" | "onSelect">) {
  // the chips that scroll sideways fade at an edge with more behind it (#527)
  const list = useScrollEdges<HTMLOListElement>();
  const withIssues = new Set(store.issues.map((i) => i.name));

  useEffect(() => {
    if (!selected || !list.current) return;
    const item = list.current.querySelector<HTMLElement>(
      `[data-name="${CSS.escape(selected)}"]`,
    );
    item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected]);

  if (store.commands.length === 0)
    return <span class="muted">No commands yet.</span>;
  return (
    <ol ref={list} class="history-items">
      {store.commands.map((command, index) => (
        <li key={command.name}>
          <button
            type="button"
            class="history-item"
            data-name={command.name}
            aria-pressed={command.name === selected}
            title={`${index + 1}. ${command.command}`}
            onClick={() => onSelect(command.name)}
          >
            <Icon name={KINDS[command.command] as IconName} size={14} />
            {command.name}
            {withIssues.has(command.name) && (
              <span class="history-issue" aria-label="has issues">
                <Icon name="warning" size={12} />
              </span>
            )}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function History({
  store,
  selected,
  onSelect,
  tools,
  status,
  compact = false,
}: Props) {
  // the sheet of the list of a compact layout (#527)
  const [open, setOpen] = useState(false);
  const sheet = compact && open;
  return (
    <section
      class="history"
      aria-label="History"
      onKeyDown={(event) => {
        if (sheet && event.key === "Escape") {
          setOpen(false);
          event.stopPropagation();
        }
      }}
    >
      {sheet && (
        <div id="history-sheet" class="history-sheet">
          <Items
            store={store}
            selected={selected}
            onSelect={(name) => {
              setOpen(false);
              onSelect(name);
            }}
          />
        </div>
      )}
      <button
        type="button"
        class="icon-button"
        aria-label="Step back"
        title={withHint("Undo", "undo")}
        disabled={!store.canUndo}
        onClick={() => store.undo()}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="Step forward"
        title={withHint("Redo", "redo")}
        disabled={!store.canRedo}
        onClick={() => store.redo()}
      >
        <Icon name="redo" />
      </button>
      {tools}
      {compact ? (
        <button
          type="button"
          class="icon-button"
          aria-label="Commands"
          aria-controls="history-sheet"
          aria-expanded={open}
          title={`The ${store.commands.length} commands of the model`}
          onClick={() => setOpen(!open)}
        >
          <Icon name="history" />
        </button>
      ) : (
        <>
          <span class="history-separator" aria-hidden="true" />
          <Items store={store} selected={selected} onSelect={onSelect} />
        </>
      )}
      {status}
    </section>
  );
}
