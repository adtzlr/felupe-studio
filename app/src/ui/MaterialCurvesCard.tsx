// The force-stretch curves of a hyperelastic material in its properties (#644, ADR
// 0028): the normal force per undeformed area over the stretch of the load cases
// uniaxial, planar shear and biaxial, like `plot()` of FElupe, evaluated by Python.
import { useEffect, useState } from "preact/hooks";
import type { Command } from "../core/commands";
import { linePath, niceTicks, scale } from "../core/curve";
import {
  type CurvesCache,
  curvesDomain,
  curvesKey,
  curvesMaterial,
  type MaterialCurves,
} from "../core/materialcurves";
import { unitOf, unitsOf, withUnit } from "../core/units";

interface Props {
  /** The name of the material. */
  name: string;
  commands: readonly Command[];
  /** Without it (no runtime), a material shows no curves. */
  curves?: CurvesCache;
}

type State =
  | { state: "evaluating" }
  | { state: "ready"; result: MaterialCurves }
  | { state: "error"; message: string };

// the size of the chart in pixels and the margins of the plot area
const WIDTH = 320;
const HEIGHT = 200;
const MARGIN = { top: 22, right: 12, bottom: 34, left: 44 };

/** A tick label: compact, without floating noise. */
const tick = (value: number) => String(Number(value.toPrecision(6)));

/** The last line of an error of Python, e.g. its exception and message. */
const lastLine = (message: string) =>
  message.trim().split("\n").at(-1) ?? message;

export function MaterialCurvesCard({ name, commands, curves }: Props) {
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
      {state.state === "ready" && <Chart result={state.result} unit={stress} />}
    </section>
  );
}

function Chart({
  result,
  unit,
}: {
  result: MaterialCurves;
  unit: string | undefined;
}) {
  const domain = curvesDomain(result);
  const errors = result.curves.filter((c) => c.error);
  if (!domain)
    return (
      <ul class="material-curves-errors">
        {errors.map((c) => (
          <li key={c.load_case} class="warning">
            {c.label}: {c.error}
          </li>
        ))}
      </ul>
    );
  const xTicks = niceTicks(...domain.x, 6);
  const yTicks = niceTicks(...domain.y, 5);
  const xDomain: [number, number] = [xTicks[0], xTicks.at(-1)!];
  const yDomain: [number, number] = [yTicks[0], yTicks.at(-1)!];
  const x = scale(xDomain, [MARGIN.left, WIDTH - MARGIN.right]);
  const y = scale(yDomain, [HEIGHT - MARGIN.bottom, MARGIN.top]);
  const yLabel = withUnit("Force per undeformed area N/A", unit);
  const shown = result.curves.filter((c) => c.stretch && c.force);
  return (
    <>
      <div class="curve-plot material-curves-plot">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          width={WIDTH}
          height={HEIGHT}
          role="img"
          aria-label={`${yLabel} over the stretch l/L: ${shown.map((c) => c.label).join(", ")}`}
        >
          <g class="grid">
            {xTicks.map((t) => (
              <line
                key={`x${t}`}
                class={t === 1 ? "zero" : undefined}
                x1={x(t)}
                x2={x(t)}
                y1={y(yDomain[0])}
                y2={MARGIN.top}
              />
            ))}
            {yTicks.map((t) => (
              <line
                key={`y${t}`}
                class={t === 0 ? "zero" : undefined}
                x1={MARGIN.left}
                x2={WIDTH - MARGIN.right}
                y1={y(t)}
                y2={y(t)}
              />
            ))}
          </g>
          <g class="ticks">
            {xTicks.map((t) => (
              <text
                key={`x${t}`}
                x={x(t)}
                y={HEIGHT - MARGIN.bottom + 14}
                text-anchor="middle"
              >
                {tick(t)}
              </text>
            ))}
            {yTicks.map((t) => (
              <text
                key={`y${t}`}
                x={MARGIN.left - 6}
                y={y(t) + 3.5}
                text-anchor="end"
              >
                {tick(t)}
              </text>
            ))}
            <text
              class="axis-label"
              x={(MARGIN.left + WIDTH - MARGIN.right) / 2}
              y={HEIGHT - 4}
              text-anchor="middle"
            >
              Stretch l/L
            </text>
            <text class="axis-label" x={MARGIN.left} y={12}>
              {yLabel}
            </text>
          </g>
          {shown.map((c) => (
            <path
              key={c.load_case}
              class={`curve load-case-${c.load_case}`}
              d={linePath(
                c.stretch!.map((u, i) => ({ substep: i, u, f: c.force![i] })),
                x,
                y,
              )}
            >
              <title>{c.label}</title>
            </path>
          ))}
        </svg>
      </div>
      <ul class="material-curves-legend" aria-label="Load cases">
        {result.curves.map((c) => (
          <li key={c.load_case} class={c.error ? "warning" : undefined}>
            <span
              class={`swatch load-case-${c.load_case}`}
              aria-hidden="true"
            />
            {c.label}
            {c.error && `: ${c.error}`}
          </li>
        ))}
      </ul>
    </>
  );
}
