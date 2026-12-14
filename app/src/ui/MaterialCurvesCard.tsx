// The force-stretch curves of a hyperelastic material in its properties (#644, ADR
// 0028): the normal force per undeformed area over the stretch of the load cases
// uniaxial, planar shear and biaxial, like `plot()` of FElupe, evaluated by Python,
// with the measurements of the project as points (ADR 0029).
import { useEffect, useState } from "preact/hooks";
import type { Command } from "../core/commands";
import {
  type CurvesCache,
  curvesDomain,
  curvesKey,
  curvesMaterial,
  type MaterialCurves,
} from "../core/materialcurves";
import type { MeasuredPoints } from "../core/measurements";
import { unitOf, unitsOf } from "../core/units";
import { StretchChart, StretchLegend } from "./StretchChart";

interface Props {
  /** The name of the material. */
  name: string;
  commands: readonly Command[];
  /** Without it (no runtime), a material shows no curves. */
  curves?: CurvesCache;
  /** The read measurements of the project, shown as points (ADR 0029). */
  measured?: readonly MeasuredPoints[];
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
}: Props) {
  // only a hyperelastic material of the registry has curves
  const material = curves && curvesMaterial(name, commands);
  const key = material ? curvesKey(material) : undefined;
  const [state, setState] = useState<State>({ state: "evaluating" });

  useEffect(() => {
    if (!material || !curves) return;
    let current = true;
    setState({ state: "evaluating" });
    curves.get(material).then(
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

  if (!material) return null;
  const stress = unitOf("stress", unitsOf(commands));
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
      {state.state === "evaluating" && <p class="muted">Evaluating…</p>}
      {state.state === "error" && (
        <p class="warning">Curves not evaluated: {state.message}</p>
      )}
      {state.state === "ready" && (
        <Chart result={state.result} measured={measured} unit={stress} />
      )}
    </section>
  );
}

function Chart({
  result,
  measured,
  unit,
}: {
  result: MaterialCurves;
  measured: readonly MeasuredPoints[];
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
      <StretchChart curves={result.curves} measured={measured} unit={unit} />
      <StretchLegend curves={result.curves} measured={measured} />
    </>
  );
}
