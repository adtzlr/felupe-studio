// The controls of the fields of a command form (#312), by the type of their input:
// text, numbers, lists, coordinates, choices, variants and references.
import type { JSX } from "preact";
import {
  choiceOptions,
  type FieldSpec,
  getValue,
  type Input,
  isColor,
  kindLabel,
  nextReference,
  offered,
} from "../core/form";
import { automaticColor } from "../viewer/layers";
import { OTHER } from "../viewer/palette";
import {
  coordinatesText,
  numberText,
  parseCoordinates,
  parseIntegers,
  parseShapes,
  parseValue,
  parseValues,
  shapesText,
  valueOf,
} from "./formText";
import type { Form } from "./useCommandForm";

/** Selected option of a variant field: a value, or the marker key of an object. */
export function currentVariant(spec: FieldSpec, value: unknown): string {
  if (spec.input.type !== "variant") return "";
  if (typeof value === "string") return value;
  const keys = value && typeof value === "object" ? Object.keys(value) : [];
  const { options, seeds } = spec.input;
  // the option whose seed (its required properties) the value has, e.g. a point
  // set at a bound `{ bound, axis }`, not by a coordinate `{ axis, value }` (#181)
  const complete = options.find((o) => {
    const seed = seeds[o.value];
    return (
      keys.includes(o.value) &&
      (seed === null ||
        typeof seed !== "object" ||
        Object.keys(seed).every((k) => keys.includes(k)))
    );
  });
  return (complete ?? options.find((o) => keys.includes(o.value)) ?? options[0])
    .value;
}

/**
 * Consecutive options of the same group, e.g. the kinds of materials (#259); no
 * group of all options, e.g. the types of a load case of the menu *Load case* (#454).
 */
function optionGroups<T extends { group?: string }>(options: readonly T[]) {
  const groups: { group?: string; options: T[] }[] = [];
  for (const option of options) {
    const last = groups.at(-1);
    if (last && option.group && last.group === option.group)
      last.options.push(option);
    else groups.push({ group: option.group, options: [option] });
  }
  return groups.length === 1 ? [{ options: groups[0].options }] : groups;
}

/** The props of a control for assistive tools: its id, label and descriptions. */
interface Common {
  id: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

interface Args<T extends Input["type"]> {
  form: Form;
  spec: FieldSpec;
  input: Extract<Input, { type: T }>;
  common: Common;
  value: unknown;
}

function TextControl({
  form,
  spec,
  common,
  value,
}: Omit<Args<"text">, "input">) {
  return (
    <input
      {...common}
      type="text"
      value={typeof value === "string" ? value : ""}
      placeholder={spec.placeholder}
      autocomplete="off"
      spellcheck={false}
      onInput={(event) =>
        form.change(spec, event.currentTarget.value || undefined)
      }
    />
  );
}

/**
 * An own color of a mesh (#336), a cell set or a section (#376): a color picker, its
 * hex value and back to the automatic color, which the picker shows without an own
 * one.
 */
function ColorControl({ form, spec, common, value }: Args<"color">) {
  const { commands, editing } = form.context;
  const automatic = automaticColor(commands, form.type, editing) ?? OTHER;
  return (
    <div class="color-field">
      <input
        type="color"
        aria-label={`Pick the ${spec.label.toLowerCase()}`}
        value={(isColor(value) ? value : automatic).toLowerCase()}
        onInput={(event) => form.change(spec, event.currentTarget.value)}
      />
      <input
        {...common}
        type="text"
        value={typeof value === "string" ? value : ""}
        placeholder={`${spec.placeholder ?? "automatic"} (${automatic})`}
        autocomplete="off"
        spellcheck={false}
        onInput={(event) =>
          form.change(spec, event.currentTarget.value || undefined)
        }
      />
      <button
        type="button"
        class="button"
        title="Automatic color by position in the model"
        disabled={value === undefined}
        onClick={() => form.change(spec, undefined)}
      >
        Automatic
      </button>
    </div>
  );
}

function NumberControl({ form, spec, input, common, value }: Args<"number">) {
  const parse = (text: string) => parseValue(text, input.expressions);
  return (
    <input
      {...common}
      type="text"
      {...form.numberField(spec, input.expressions)}
      inputMode={form.mode(
        input.expressions,
        input.integer ? "numeric" : "decimal",
      )}
      value={form.texts[spec.key]?.text ?? numberText(value)}
      placeholder={spec.placeholder}
      autocomplete="off"
      spellcheck={false}
      onInput={(event) => {
        const text = event.currentTarget.value;
        form.change(spec, parse(text), { text, parse });
      }}
    />
  );
}

function IntegersControl({ form, spec, common, value }: Args<"integers">) {
  return (
    <input
      {...common}
      type="text"
      inputMode="numeric"
      value={
        form.texts[spec.key]?.text ??
        (Array.isArray(value) ? value.join(", ") : "")
      }
      placeholder={spec.placeholder}
      autocomplete="off"
      onInput={(event) => {
        const text = event.currentTarget.value;
        form.change(spec, parseIntegers(text), { text, parse: parseIntegers });
      }}
    />
  );
}

/** The shapes of the state variables of a strain-based function (#425). */
function ShapesControl({ form, spec, common, value }: Args<"shapes">) {
  return (
    <input
      {...common}
      type="text"
      value={form.texts[spec.key]?.text ?? shapesText(value)}
      placeholder={spec.placeholder}
      autocomplete="off"
      spellcheck={false}
      onInput={(event) => {
        const text = event.currentTarget.value;
        form.change(spec, parseShapes(text), { text, parse: parseShapes });
      }}
    />
  );
}

function NumbersControl({ form, spec, input, common, value }: Args<"numbers">) {
  // one number of a number or a list of numbers is a number (#225)
  const parse = (text: string) => {
    const numbers = parseValues(text, input.expressions);
    if (!input.collapse) return numbers;
    return numbers.length > 1 ? numbers : numbers[0];
  };
  const shown = Array.isArray(value)
    ? value.map(valueOf).join(", ")
    : numberText(value);
  return (
    <input
      {...common}
      type="text"
      {...form.numberField(spec, input.expressions)}
      inputMode={form.mode(input.expressions, "decimal")}
      value={form.texts[spec.key]?.text ?? shown}
      placeholder={spec.placeholder}
      autocomplete="off"
      spellcheck={false}
      onInput={(event) => {
        const text = event.currentTarget.value;
        form.change(spec, parse(text), { text, parse });
      }}
    />
  );
}

function CoordinatesControl({
  form,
  spec,
  input,
  common,
  value,
}: Args<"coordinates">) {
  const text = form.texts[spec.key]?.text ?? coordinatesText(value);
  return (
    <textarea
      {...common}
      value={text}
      rows={Math.min(Math.max(2, text.split("\n").length), 8)}
      placeholder={spec.placeholder ?? "0, 0, 0"}
      autocomplete="off"
      spellcheck={false}
      onInput={(event) => {
        const text = event.currentTarget.value;
        const parse = (text: string) =>
          parseCoordinates(text, input.expressions);
        form.change(spec, parse(text), { text, parse });
      }}
    />
  );
}

function ChoiceControl({ form, spec, common, value }: Args<"choice">) {
  const { empty, options } = choiceOptions(spec, value);
  return (
    <select
      {...common}
      value={typeof value === "string" ? value : ""}
      onChange={(event) =>
        form.change(spec, event.currentTarget.value || undefined)
      }
    >
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function VariantControl({ form, spec, input, common, value }: Args<"variant">) {
  const current = currentVariant(spec, value);
  // an option kept for the projects that have it only if it is the value (#661)
  const offered = input.options.filter((o) => !o.legacy || o.value === current);
  return (
    <select
      {...common}
      value={current}
      onChange={(event) =>
        form.change(spec, input.seeds[event.currentTarget.value])
      }
    >
      {optionGroups(offered).map(({ group, options }) => {
        const items = options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ));
        // the groups of the menus of the ribbon, e.g. of the materials (#259)
        return group ? (
          <optgroup key={`group-${group}`} label={group}>
            {items}
          </optgroup>
        ) : (
          items
        );
      })}
    </select>
  );
}

function MultiChoiceControl({
  form,
  spec,
  input,
  common,
  value,
}: Args<"multichoice">) {
  const items = Array.isArray(value) ? (value as string[]) : [];
  return (
    <div
      {...common}
      role="group"
      aria-labelledby={`${common.id}-label`}
      class="checks"
    >
      {input.options.map((o) => (
        <label key={o.value} class="check">
          <input
            type="checkbox"
            checked={items.includes(o.value)}
            onChange={(event) => {
              const on = event.currentTarget.checked;
              const next = input.options
                .map((x) => x.value)
                .filter((v) => (v === o.value ? on : items.includes(v)));
              form.change(spec, next);
            }}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** A reference to one object: a select of the objects of its kind. */
function ReferenceControl(args: Args<"reference">) {
  // a list of at most one, e.g. the mesh of an operation (ADR 0019): one select
  const one = args.input.maxItems === 1;
  const { minItems, maxItems } = args.input;
  // a list of a fixed number, in order, e.g. the two meshes of fill_between, or of a
  // number up to a maximum, e.g. the section, the path and the optional end section
  // of an extrusion (#516)
  if (args.input.multiple && maxItems !== undefined && maxItems > 1)
    if (minItems <= maxItems) return <OrderedReferences {...args} />;
  // a list in order that may repeat an object, e.g. the steps of a job (#331)
  if (args.input.multiple && args.input.repeats)
    return <SequenceReferences {...args} />;
  if (args.input.multiple && !one) return <ReferencesControl {...args} />;
  const { form, spec, input, common, value } = args;
  const names = offered(spec, form.draft, form.context);
  const kind = kindLabel(input.kind);
  const raw = one && Array.isArray(value) ? value[0] : value;
  const current = typeof raw === "string" ? raw : "";
  const missing = current !== "" && !names.includes(current);
  return (
    <select
      {...common}
      value={current}
      onChange={(event) => {
        const name = event.currentTarget.value || undefined;
        form.change(spec, one && name ? [name] : name);
      }}
    >
      {(!spec.required || current === "") && (
        <option value="">
          {spec.required ? `Select a ${kind}` : (spec.placeholder ?? "none")}
        </option>
      )}
      {missing && <option value={current}>{current} (missing)</option>}
      {names.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );
}

/**
 * A number of references in order: one select per item (ADR 0019), with the labels of
 * the items if the schema has them. The items after the least number are optional
 * (#516): they can be left empty, and the list ends with the last one chosen.
 */
function OrderedReferences({
  form,
  spec,
  input,
  common,
  value,
}: Args<"reference">) {
  const names = offered(spec, form.draft, form.context);
  const kind = kindLabel(input.kind);
  const items = Array.isArray(value) ? (value as string[]) : [];
  const count = input.maxItems ?? items.length;
  const least = input.minItems;
  return (
    <div
      {...common}
      role="group"
      aria-labelledby={`${common.id}-label`}
      class="ordered"
    >
      {Array.from({ length: count }, (_, i) => {
        const current = items[i] ?? "";
        const missing = current !== "" && !names.includes(current);
        const label = input.labels?.[i] ?? `${spec.label} ${i + 1}`;
        const optional = i >= least;
        return (
          <select
            key={i}
            aria-label={optional ? `${label} (optional)` : label}
            value={current}
            onChange={(event) => {
              const next = Array.from(
                { length: count },
                (_, k) => items[k] ?? "",
              );
              next[i] = event.currentTarget.value;
              // no empty items after the last one chosen, if they are optional
              while (next.length > least && next.at(-1) === "") next.pop();
              form.change(spec, next.some(Boolean) ? next : undefined);
            }}
          >
            {(current === "" || optional) && (
              <option value="">{optional ? "none" : `Select a ${kind}`}</option>
            )}
            {missing && <option value={current}>{current} (missing)</option>}
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        );
      })}
    </div>
  );
}

/**
 * References in order that may repeat an object, e.g. the steps of a job (#331),
 * load, unload, load: a numbered select per item with a button that removes it, and
 * one that adds the object after the last item (`nextReference`).
 */
function SequenceReferences({
  form,
  spec,
  input,
  common,
  value,
}: Args<"reference">) {
  const names = offered(spec, form.draft, form.context);
  const kind = kindLabel(input.kind);
  const items = Array.isArray(value) ? (value as string[]) : [];
  const set = (next: string[]) =>
    form.change(spec, next.length || spec.required ? next : undefined);
  const next = nextReference(names, items);
  return (
    <div
      {...common}
      role="group"
      aria-labelledby={`${common.id}-label`}
      class="sequence"
    >
      {names.length === 0 && items.length === 0 && (
        <span class="muted">No {kind} yet.</span>
      )}
      {items.map((current, i) => {
        const missing = !names.includes(current);
        return (
          <div key={i} class="sequence-item">
            <span class="sequence-number muted" aria-hidden="true">
              {i + 1}
            </span>
            <select
              aria-label={`${spec.label} ${i + 1}`}
              value={current}
              onChange={(event) =>
                set(
                  items.map((v, k) =>
                    k === i ? event.currentTarget.value : v,
                  ),
                )
              }
            >
              {missing && <option value={current}>{current} (missing)</option>}
              {names.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              class="icon-button"
              aria-label={`Remove ${kind} ${i + 1}`}
              title="Remove"
              disabled={items.length <= input.minItems}
              onClick={() => set(items.filter((_, k) => k !== i))}
            >
              ×
            </button>
          </div>
        );
      })}
      {names.length > 0 && (
        <div class="rows-actions">
          <button
            type="button"
            class="button"
            onClick={() => next !== undefined && set([...items, next])}
          >
            + Add {kind}
          </button>
        </div>
      )}
    </div>
  );
}

/** The hint of a section without volume in the sections of a step (#429). */
export const OFF_HINT = "zero volume (V = 0), inactive in all steps";

/**
 * The lists of a step whose default is all objects of the kind (#563): a checkbox
 * *All* leaves the list out, so that objects added later are in the step too.
 */
export const STEP_CHOICES: readonly string[] = [
  "sections",
  "constraints",
  "loads",
  "boundaries",
];

/** References to several objects: a checkbox per object of the kind. */
function ReferencesControl({
  form,
  spec,
  input,
  common,
  value,
}: Args<"reference">) {
  const names = offered(spec, form.draft, form.context);
  const kind = kindLabel(input.kind);
  const items = Array.isArray(value) ? (value as string[]) : [];
  const all = [...names, ...items.filter((item) => !names.includes(item))];
  // the sections without volume of a step, off in every step (#429): grayed out,
  // their choice kept
  const off =
    form.type === "step.add" && spec.key === "sections"
      ? form.context.withoutVolume
      : undefined;
  // a checkbox All of a list of a step (#563): checked, the list is left out (all
  // objects, also those added later); unchecked, the choice is kept, also none
  const choosesAll =
    form.type === "step.add" && STEP_CHOICES.includes(spec.key);
  const every = choosesAll && value === undefined;
  return (
    <div
      {...common}
      role="group"
      aria-labelledby={`${common.id}-label`}
      class="checks"
    >
      {all.length === 0 && <span class="muted">No {kind} yet.</span>}
      {choosesAll && (all.length > 0 || !every) && (
        <label class="check all">
          <input
            type="checkbox"
            checked={every}
            onChange={(event) =>
              // unchecked, all objects stay chosen until one is unchecked
              form.change(
                spec,
                event.currentTarget.checked ? undefined : [...names],
              )
            }
          />
          All
        </label>
      )}
      {all.map((name) => (
        <label
          key={name}
          class={off?.has(name) ? "check off" : "check"}
          title={off?.has(name) ? OFF_HINT : undefined}
        >
          <input
            type="checkbox"
            checked={every || items.includes(name)}
            disabled={every}
            onChange={(event) => {
              const on = event.currentTarget.checked;
              const next = all.filter((v) =>
                v === name ? on : items.includes(v),
              );
              // a list of a step may be empty: none of the kind (#563)
              form.change(
                spec,
                next.length || spec.required || choosesAll ? next : undefined,
              );
            }}
          />
          {names.includes(name) ? name : `${name} (missing)`}
          {off?.has(name) && <small>{OFF_HINT}</small>}
        </label>
      ))}
      {!choosesAll &&
        !spec.required &&
        items.length === 0 &&
        all.length > 0 &&
        spec.placeholder && (
          <span class="muted">{spec.placeholder} (default)</span>
        )}
    </div>
  );
}

/**
 * The controls by the type of their input; toggles, booleans and rows are rows of
 * the form of their own (FormRows.tsx).
 */
const CONTROLS: {
  [T in Input["type"]]?: (args: Args<T>) => JSX.Element;
} = {
  name: TextControl,
  text: TextControl,
  color: ColorControl,
  number: NumberControl,
  integers: IntegersControl,
  shapes: ShapesControl,
  numbers: NumbersControl,
  coordinates: CoordinatesControl,
  choice: ChoiceControl,
  variant: VariantControl,
  multichoice: MultiChoiceControl,
  reference: ReferenceControl,
};

/** The describing elements of a field: its hint, its error and its value. */
function describedBy(form: Form, spec: FieldSpec, id: string) {
  const error = form.errorOf(spec.key);
  const issue = form.issueOf(spec);
  return (
    [
      (spec.off ?? spec.hint) && `${id}-hint`,
      (error || issue) && `${id}-error`,
      !error && form.valueHint(spec) && `${id}-value`,
    ]
      .filter(Boolean)
      .join(" ") || undefined
  );
}

/** The control of a field, with its id, label and descriptions for assistive tools. */
export function control(form: Form, spec: FieldSpec): JSX.Element | null {
  const id = form.idOf(spec.key);
  const common: Common = {
    id,
    // a cell of rows has no visible label of its own
    "aria-label":
      spec.row === undefined ? undefined : `${spec.label} ${spec.row + 1}`,
    "aria-invalid": form.errorOf(spec.key) ? true : undefined,
    "aria-describedby": describedBy(form, spec, id),
  };
  const render = CONTROLS[spec.input.type] as
    ((args: Args<Input["type"]>) => JSX.Element) | undefined;
  if (!render) return null;
  const value = getValue(form.draft, spec.path);
  return render({ form, spec, input: spec.input, common, value });
}
