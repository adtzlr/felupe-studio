// The force-stretch curves of a hyperelastic material in its properties (#644, ADR
// 0028): the normal force per undeformed area over the stretch of the load cases
// uniaxial, planar shear and biaxial, like `plot()` of FElupe, evaluated by Python,
// with the measurements of the project as points (ADR 0029), over their stretches
// too, and the fit of its parameters on them (#646). A time-dependent material (#683)
// is loaded and unloaded at a stretch rate, which is chosen here, and is not fitted.
import { useEffect, useRef, useState } from "preact/hooks";
import type { Command, MaterialAdd } from "../core/commands";
import {
  type CurvesCache,
  curvesDomain,
  curvesKey,
  curvesMaterial,
  fittable,
  type MaterialCurves,
  RATE,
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
  // only a hyperelastic or viscoelastic material of the registry has curves
  const material = curves && curvesMaterial(name, commands);
  const command = commands.find((c) => c.name === name) as MaterialAdd;
  // a time-dependent material at its stretch rate (#683), not fitted
  const timed = command !== undefined && !fittable(command);
  const [chosenRate, setRate] = useState(RATE);
  const rate = timed ? chosenRate : undefined;
  // the curves cover the stretches of the measurements too (ADR 0029)
  const ranges = stretchRanges(measured);
  const key = material ? curvesKey(material, ranges, rate) : undefined;
  const [state, setState] = useState<State>({ state: "evaluating" });
  const fitting = useFit(name, commands, measured, fit);

  useEffect(() => {
    if (!material || !curves) return;
    let current = true;
    setState({ state: "evaluating" });
    curves.get(material, ranges, rate).then(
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
  const preview = usePreview(fitting.state, material, ranges, curves);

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
      {timed && (
        <RateField
          rate={chosenRate}
          onRate={setRate}
          time={unitOf("time", units)}
        />
      )}
      {state.state === "evaluating" && <p class="muted">Evaluating…</p>}
      {state.state === "error" && (
        <p class="warning">Curves not evaluated: {state.message}</p>
      )}
      {state.state === "ready" && (
        <Chart
          result={state.result}
          measured={measured}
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
 * The stretch rate of the curves of a time-dependent material (#683): loaded and
 * unloaded from the undeformed state at a constant rate, per unit time.
 */
function RateField({
  rate,
  onRate,
  time,
}: {
  rate: number;
  onRate: (rate: number) => void;
  time: string | undefined;
}) {
  return (
    <label class="field material-curves-rate">
      <span>Stretch rate{time ? ` [1/${time}]` : ""}</span>
      <input
        type="number"
        min={0}
        step="any"
        value={rate}
        title="Loaded and unloaded from the undeformed state at this stretch rate"
        onChange={(event) => {
          const value = Number(event.currentTarget.value);
          if (Number.isFinite(value) && value > 0) onRate(value);
          else event.currentTarget.value = String(rate);
        }}
      />
    </label>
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
  ranges: ReturnType<typeof stretchRanges>,
  curves: CurvesCache | undefined,
): LoadCaseCurve[] | undefined {
  const [preview, setPreview] = useState<LoadCaseCurve[]>();
  const values = fit.state === "done" ? fit.result.values : undefined;
  useEffect(() => {
    setPreview(undefined);
    if (!values || !material || !curves) return;
    let current = true;
    curves.get(withValues(material, values), ranges).then(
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
