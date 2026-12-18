// The force-stretch curves of a hyperelastic material in its properties (#644, ADR
// 0028): the normal force per undeformed area over the stretch of the load cases
// uniaxial, planar shear and biaxial, like `plot()` of FElupe, evaluated by Python,
// with the measurements of the project as points (ADR 0029), over their stretches
// too, and the fit of its parameters on them (#646). A time-dependent material (#683)
// is loaded and unloaded in cycles at a stretch rate, chosen here, and is not fitted.
// The load cases and the resolution of the stretches are chosen too (#704).
import { useEffect, useRef, useState } from "preact/hooks";
import type { Command, MaterialAdd } from "../core/commands";
import {
  type CurvesCache,
  curvesDomain,
  curvesKey,
  curvesMaterial,
  type CurvesOptions,
  defaultLoadCases,
  fittable,
  hasRate,
  type LoadCase,
  LOAD_CASE_LABELS,
  loadCasesOf,
  type Loading,
  LOADING,
  loadingProblem,
  type MaterialCurves,
  type Resolution,
  stretchRanges,
} from "../core/materialcurves";
import {
  type FitMaterial,
  fitParameters,
  withValues,
} from "../core/materialfit";
import type { MeasuredPoints } from "../core/measurements";
import { unitOf, unitsOf } from "../core/units";
import {
  DEFAULT_CHOICE,
  type FitChoice,
  fittedKeys,
  type FitState,
  isChosen,
  MaterialFit,
} from "./MaterialFit";
import { StretchChart, StretchLegend } from "./StretchChart";
import type { LoadCaseCurve } from "../worker/protocol";

interface Props {
  /** The name of the material. */
  name: string;
  commands: readonly Command[];
  /** Without it (no runtime), a material shows no curves. */
  curves?: CurvesCache;
  /** The read measurements of the project, shown as points (ADR 0029). */
  measured?: readonly MeasuredPoints[];
  /** Fits the parameters on the measurements (#646); without it, no fit. */
  fit?: FitMaterial;
  /** Apply the fitted values: the material with them, as one undo step. */
  onApply?: (command: Command) => void;
}

type State =
  | { state: "evaluating" }
  | { state: "ready"; result: MaterialCurves }
  | { state: "error"; message: string };

/** The last line of an error of Python, e.g. its exception and message. */
const lastLine = (message: string) =>
  message.trim().split("\n").at(-1) ?? message;

export function MaterialCurvesCard({
  name,
  commands,
  curves,
  measured = [],
  fit,
  onApply,
}: Props) {
  // only a hyperelastic, viscoelastic or inelastic material of the registry has
  // curves
  const material = curves && curvesMaterial(name, commands);
  const command = commands.find((c) => c.name === name) as MaterialAdd;
  // a time-dependent (#683) or inelastic material (#688) in the cycles of its
  // loading, not fitted
  const timed = command !== undefined && !fittable(command);
  const [chosen, setLoading] = useState<Loading>(LOADING);
  const loading = timed ? chosen : undefined;
  const [loadCases, setLoadCases] = useLoadCases(command);
  const [resolution, setResolution] = useState<Resolution>("default");
  // the curves cover the stretches of the measurements too (ADR 0029)
  const options: CurvesOptions = {
    ranges: stretchRanges(measured),
    loading,
    load_cases: [...loadCases],
    resolution,
  };
  const key = material ? curvesKey(material, options) : undefined;
  const [state, setState] = useState<State>({ state: "evaluating" });
  const fitting = useFit(name, commands, measured, fit);

  useEffect(() => {
    if (!material || !curves) return;
    let current = true;
    setState({ state: "evaluating" });
    curves.get(material, options).then(
      (result) => current && setState({ state: "ready", result }),
      (error: Error) =>
        current &&
        setState({ state: "error", message: lastLine(error.message) }),
    );
    return () => {
      current = false;
    };
    // the material by its key: a new object of the same material is not evaluated
  }, [key, curves]);

  // a fit is for the material that it fitted: discarded when it changes
  useEffect(() => fitting.discard(), [key]);
  const preview = usePreview(fitting.state, material, options, curves);

  if (!material) return null;
  const units = unitsOf(commands);
  const stress = unitOf("stress", units);
  return (
    <section class="material-curves" aria-label="Force-stretch curves">
      <div class="material-curves-head">
        <strong>Force-stretch curves</strong>
        {state.state === "ready" && (
          <span class="muted">
            {state.result.incompressible ? "Incompressible" : "Compressible"}
          </span>
        )}
      </div>
      <CurveOptions
        available={loadCasesOf(command)}
        loadCases={loadCases}
        onLoadCases={setLoadCases}
        resolution={resolution}
        onResolution={setResolution}
      />
      {timed && (
        <LoadingFields
          loading={chosen}
          onLoading={setLoading}
          // the stretch rate of a time-dependent material, not of MORPH (#688)
          time={hasRate(command) ? (unitOf("time", units) ?? "") : undefined}
        />
      )}
      {state.state === "evaluating" && <p class="muted">Evaluating…</p>}
      {state.state === "error" && (
        <p class="warning">Curves not evaluated: {state.message}</p>
      )}
      {state.state === "ready" && (
        <Chart
          result={state.result}
          measured={measured.filter((m) => loadCases.includes(m.load_case))}
          preview={preview}
          unit={stress}
        />
      )}
      {fit && !timed && measured.some((m) => m.measurement) && (
        <MaterialFit
          parameters={fitParameters(command)}
          measured={measured.filter((m) => m.measurement)}
          choice={fitting.choice}
          onChoice={fitting.setChoice}
          fit={fitting.state}
          onFit={fitting.run}
          onApply={() => {
            if (fitting.state.state !== "done") return;
            onApply?.(withValues(command, fitting.state.result.values));
            fitting.discard();
          }}
          onDiscard={fitting.discard}
          unit={stress}
        />
      )}
    </section>
  );
}

/**
 * The chosen load cases of the curves of a material (#704), its default load cases
 * again when they change, e.g. with its model.
 */
function useLoadCases(command: MaterialAdd | undefined) {
  const defaults = command ? defaultLoadCases(command) : [];
  const [chosen, setChosen] = useState({ defaults, loadCases: defaults });
  const loadCases =
    chosen.defaults.join() === defaults.join() ? chosen.loadCases : defaults;
  const setLoadCases = (loadCases: readonly LoadCase[]) =>
    setChosen({ defaults, loadCases });
  return [loadCases, setLoadCases] as const;
}

/**
 * The load cases of the curves (#704), at least one of them, and the resolution of
 * their stretches: coarser by default, fine like `plot()` of FElupe.
 */
function CurveOptions({
  available,
  loadCases,
  onLoadCases,
  resolution,
  onResolution,
}: {
  available: readonly LoadCase[];
  loadCases: readonly LoadCase[];
  onLoadCases: (loadCases: readonly LoadCase[]) => void;
  resolution: Resolution;
  onResolution: (resolution: Resolution) => void;
}) {
  return (
    <div class="material-curves-options">
      <div class="checks" role="group" aria-label="Load cases">
        {available.map((loadCase) => (
          <label key={loadCase} class="check">
            <input
              type="checkbox"
              checked={loadCases.includes(loadCase)}
              disabled={loadCases.length === 1 && loadCases[0] === loadCase}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                onLoadCases(
                  available.filter((c) =>
                    c === loadCase ? on : loadCases.includes(c),
                  ),
                );
              }}
            />
            {LOAD_CASE_LABELS[loadCase]}
          </label>
        ))}
      </div>
      <label class="field">
        <span>Resolution</span>
        <select
          value={resolution}
          title="The stretches per unit stretch of the curves: fine like FElupe, coarser by default"
          onChange={(event) =>
            onResolution(event.currentTarget.value as Resolution)
          }
        >
          <option value="default">Default</option>
          <option value="fine">Fine</option>
        </select>
      </label>
    </div>
  );
}

/** The numbers of a loading with their labels and hints. */
const LOADING_NUMBERS: {
  key: "minimum" | "maximum" | "rate";
  label: string;
  title: string;
}[] = [
  {
    key: "minimum",
    label: "Min. stretch",
    title: "The least stretch of the cycles, greater than 0 and at most 1",
  },
  {
    key: "maximum",
    label: "Max. stretch",
    title: "The largest stretch of the cycles, at least 1",
  },
  {
    key: "rate",
    label: "Stretch rate",
    title: "Loaded and unloaded at this constant stretch rate",
  },
];

/**
 * The loading of the curves of a time-dependent material (#683) or of an inelastic
 * one (#688): three cycles from the undeformed state of the same or of increasing
 * amplitudes (and the last one again, #710), the least and the largest stretch (biaxial half of them) and, with a
 * `time` (its unit, or "" without units), the stretch rate per unit time. A value
 * that makes no loading is not taken.
 */
function LoadingFields({
  loading,
  onLoading,
  time,
}: {
  loading: Loading;
  onLoading: (loading: Loading) => void;
  time: string | undefined;
}) {
  return (
    <div class="material-curves-loading" role="group" aria-label="Loading">
      <label class="field">
        <span>Amplitude</span>
        <select
          value={loading.amplitude}
          title="The amplitude of the cycles from the undeformed state: constant, 3 cycles up to max and min, or increasing, 3 + 1 cycles up to max and min; biaxial with half of the stretches"
          onChange={(event) =>
            onLoading({
              ...loading,
              amplitude: event.currentTarget.value as Loading["amplitude"],
            })
          }
        >
          <option value="constant">Constant</option>
          <option value="increasing">Increasing</option>
        </select>
      </label>
      {LOADING_NUMBERS.filter(
        ({ key }) => key !== "rate" || time !== undefined,
      ).map(({ key, label, title }) => (
        <label class="field" key={key}>
          <span>
            {label}
            {key === "rate" && time ? ` [1/${time}]` : ""}
          </span>
          <input
            type="number"
            min={0}
            step="any"
            value={loading[key]}
            title={title}
            onChange={(event) => {
              const changed = {
                ...loading,
                [key]: Number(event.currentTarget.value),
              };
              if (loadingProblem(changed) === undefined) onLoading(changed);
              else event.currentTarget.value = String(loading[key]);
            }}
          />
        </label>
      ))}
    </div>
  );
}

/**
 * The fit of a material: what is chosen, by default the parameters of its model
 * and every measurement, and its state. A fit of a material that changed meanwhile
 * is not kept.
 */
function useFit(
  name: string,
  commands: readonly Command[],
  measured: readonly MeasuredPoints[],
  fit: FitMaterial | undefined,
) {
  const [choice, setChoice] = useState<FitChoice>(DEFAULT_CHOICE);
  const [state, setState] = useState<FitState>({ state: "idle" });
  const runs = useRef(0);
  const run = () => {
    const command = commands.find((c) => c.name === name);
    const material = curvesMaterial(name, commands);
    if (!fit || !material || command?.command !== "material.add") return;
    const measurements = measured
      .filter((m) => m.measurement && isChosen(m, choice))
      .map((m) => m.measurement!);
    const fitted = fittedKeys(fitParameters(command), choice);
    const current = ++runs.current;
    setState({ state: "fitting" });
    fit(
      material as unknown as Record<string, unknown>,
      measurements,
      fitted,
      choice.relative,
    ).then(
      (result) =>
        current === runs.current && setState({ state: "done", result }),
      (error: Error) =>
        current === runs.current &&
        setState({ state: "error", message: lastLine(error.message) }),
    );
  };
  const discard = () => {
    runs.current++;
    setState({ state: "idle" });
  };
  return { choice, setChoice, state, run, discard };
}

/** The curves of the fitted values of a fit, dashed in the chart. */
function usePreview(
  fit: FitState,
  material: ReturnType<typeof curvesMaterial>,
  options: CurvesOptions,
  curves: CurvesCache | undefined,
): LoadCaseCurve[] | undefined {
  const [preview, setPreview] = useState<LoadCaseCurve[]>();
  const values = fit.state === "done" ? fit.result.values : undefined;
  useEffect(() => {
    setPreview(undefined);
    if (!values || !material || !curves) return;
    let current = true;
    curves.get(withValues(material, values), options).then(
      (result) => current && setPreview(result.curves),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [values]);
  return preview;
}

function Chart({
  result,
  measured,
  preview,
  unit,
}: {
  result: MaterialCurves;
  measured: readonly MeasuredPoints[];
  preview?: readonly LoadCaseCurve[];
  unit: string | undefined;
}) {
  if (!curvesDomain(result))
    return (
      <ul class="material-curves-errors">
        {result.curves.map((c) => (
          <li key={c.load_case} class="warning">
            {c.label}: {c.error}
          </li>
        ))}
      </ul>
    );
  return (
    <>
      <StretchChart
        curves={result.curves}
        measured={measured}
        preview={preview}
        unit={unit}
      />
      <StretchLegend curves={result.curves} measured={measured} />
    </>
  );
}
