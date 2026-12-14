// The chart of the force per undeformed area over the stretch: the curves of a
// material (#644, ADR 0028) as lines and the measurements of the load cases (ADR
// 0029) as points, both in the color of their load case, and the curves of the
// fitted parameters (#646) as dashed lines.
import { linePath, niceTicks, scale } from "../core/curve";
import { seriesDomain } from "../core/materialcurves";
import type { MeasuredPoints } from "../core/measurements";
import { withUnit } from "../core/units";
import type { LoadCaseCurve } from "../worker/protocol";

// the size of the chart in pixels and the margins of the plot area
const WIDTH = 320;
const HEIGHT = 200;
const MARGIN = { top: 22, right: 12, bottom: 34, left: 44 };

/** A tick label: compact, without floating noise. */
const tick = (value: number) => String(Number(value.toPrecision(6)));

interface Props {
  /** The curves of a material, drawn as lines. */
  curves?: readonly LoadCaseCurve[];
  /** The measurements, drawn as points. */
  measured?: readonly MeasuredPoints[];
  /** The curves of the fitted parameters (#646), drawn as dashed lines. */
  preview?: readonly LoadCaseCurve[];
  /** The unit of the stress of the model settings. */
  unit: string | undefined;
}

/** The chart of the curves and the measurements, or nothing without a point. */
export function StretchChart({
  curves = [],
  measured = [],
  preview = [],
  unit,
}: Props) {
  const domain = seriesDomain([
    ...curves,
    ...preview,
    ...measured.map((m) => ({ stretch: m.stretch, force: m.stress })),
  ]);
  if (!domain) return null;
  const xTicks = niceTicks(...domain.x, 6);
  const yTicks = niceTicks(...domain.y, 5);
  const xDomain: [number, number] = [xTicks[0], xTicks.at(-1)!];
  const yDomain: [number, number] = [yTicks[0], yTicks.at(-1)!];
  const x = scale(xDomain, [MARGIN.left, WIDTH - MARGIN.right]);
  const y = scale(yDomain, [HEIGHT - MARGIN.bottom, MARGIN.top]);
  const yLabel = withUnit("Force per undeformed area N/A", unit);
  const shown = curves.filter((c) => c.stretch && c.force);
  const fitted = preview.filter((c) => c.stretch && c.force);
  const path = (c: LoadCaseCurve) =>
    linePath(
      c.stretch!.map((u, i) => ({ substep: i, u, f: c.force![i] })),
      x,
      y,
    );
  const names = [...shown.map((c) => c.label), ...measured.map((m) => m.name)];
  return (
    <div class="curve-plot material-curves-plot">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        role="img"
        aria-label={`${yLabel} over the stretch l/L: ${names.join(", ")}`}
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
        {/* the points of the measurements under the curves of the material */}
        {measured.map((m) => (
          <g key={m.name} class={`measured load-case-${m.load_case}`}>
            <title>{m.name}</title>
            {m.stretch.map((s, i) => (
              <circle key={i} cx={x(s)} cy={y(m.stress[i])} r={1.8} />
            ))}
          </g>
        ))}
        {shown.map((c) => (
          <path
            key={c.load_case}
            class={`curve load-case-${c.load_case}`}
            d={path(c)}
          >
            <title>{c.label}</title>
          </path>
        ))}
        {fitted.map((c) => (
          <path
            key={`fitted-${c.load_case}`}
            class={`curve preview load-case-${c.load_case}`}
            d={path(c)}
          >
            <title>{c.label} (fitted)</title>
          </path>
        ))}
      </svg>
    </div>
  );
}

/** The legend of the chart: the load cases of the curves and the measurements. */
export function StretchLegend({
  curves = [],
  measured = [],
}: Omit<Props, "unit">) {
  if (!curves.length && !measured.length) return null;
  return (
    <ul class="material-curves-legend" aria-label="Load cases">
      {curves.map((c) => (
        <li key={c.load_case} class={c.error ? "warning" : undefined}>
          <span class={`swatch load-case-${c.load_case}`} aria-hidden="true" />
          {c.label}
          {c.error && `: ${c.error}`}
        </li>
      ))}
      {measured.map((m) => (
        <li key={`measured ${m.name}`}>
          <span
            class={`swatch measured load-case-${m.load_case}`}
            aria-hidden="true"
          />
          {m.name}
        </li>
      ))}
    </ul>
  );
}
