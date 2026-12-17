// The table of the ramp of a step in its properties (#684, ADR 0031): the detected
// format of its CSV file, the names of its columns, the used ones marked, and the
// chart of the values of its items, times their factors, over its time column or
// over the substeps.
import type { Command } from "../core/commands";
import { linePath, niceTicks, scale } from "../core/curve";
import {
  hasTable,
  type TableChart,
  type TableStep,
  tableChart,
  tableRun,
  tableStatus,
} from "../core/tables";
import type { MeshFiles } from "../core/meshfiles";
import { formatText } from "./MeasurementCard";
import { useMeshFiles } from "./hooks";

// the size of the chart in pixels and the margins of the plot area
const WIDTH = 320;
const HEIGHT = 200;
const MARGIN = { top: 14, right: 12, bottom: 34, left: 44 };
/** The colors of the lines, one after another. */
const COLORS = 3;

/** A tick label: compact, without floating noise. */
const tick = (value: number) => String(Number(value.toPrecision(6)));

/** The range of values, widened if it is a single value. */
function domain(values: readonly number[]): [number, number] | undefined {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return undefined;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  return min === max ? [min - 1, max + 1] : [min, max];
}

export function TableCard({
  command,
  commands,
  files,
}: {
  /** Any command: only a step with a table has a card. */
  command: Command;
  commands: readonly Command[];
  files: MeshFiles;
}) {
  useMeshFiles(files);
  if (!hasTable(command)) return null;
  return <Table step={command} commands={commands} files={files} />;
}

function Table({
  step,
  commands,
  files,
}: {
  step: TableStep;
  commands: readonly Command[];
  files: MeshFiles;
}) {
  const status = tableStatus(step, commands, files);
  const info =
    status?.state === "ready" || status?.state === "error"
      ? status.info
      : undefined;
  if (!info) return null;
  const resolved = tableRun(step, commands).step as unknown as TableStep;
  const chart = tableChart(resolved, info);
  return (
    <section class="material-curves" aria-label="Table">
      <div class="material-curves-head">
        <strong>Table</strong>
        <span class="muted">{step.ramp.table.file}</span>
      </div>
      <p class="muted">{formatText(info)}</p>
      {info.columns.length > 0 && (
        <ul class="measurement-columns" aria-label="Columns">
          {info.columns.map((name, i) => (
            <li
              key={i}
              class={info.used_columns.includes(i + 1) ? "used" : "muted"}
              title={`Column ${i + 1}`}
            >
              {i + 1} {name}
            </li>
          ))}
        </ul>
      )}
      {chart && <TableChartView chart={chart} />}
    </section>
  );
}

/** The chart of the values of the item columns of a table. */
export function TableChartView({ chart }: { chart: TableChart }) {
  const xRange = domain(chart.x);
  const yRange = domain(chart.series.flatMap((s) => s.values));
  if (!xRange || !yRange || !chart.series.length) return null;
  const xTicks = niceTicks(...xRange, 6);
  const yTicks = niceTicks(...yRange, 5);
  const xDomain: [number, number] = [xTicks[0], xTicks.at(-1)!];
  const yDomain: [number, number] = [yTicks[0], yTicks.at(-1)!];
  const x = scale(xDomain, [MARGIN.left, WIDTH - MARGIN.right]);
  const y = scale(yDomain, [HEIGHT - MARGIN.bottom, MARGIN.top]);
  const path = (values: readonly number[]) =>
    linePath(
      values.map((f, i) => ({ substep: i, u: chart.x[i], f })),
      x,
      y,
    );
  return (
    <>
      <div class="curve-plot material-curves-plot">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          width={WIDTH}
          height={HEIGHT}
          role="img"
          aria-label={`${chart.series.map((s) => s.label).join(", ")} over the ${chart.xLabel.toLowerCase()}`}
        >
          <g class="grid">
            {xTicks.map((t) => (
              <line
                key={`x${t}`}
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
              {chart.xLabel}
            </text>
          </g>
          {chart.series.map((s, i) => (
            <path
              key={i}
              class={`curve table-series-${i % COLORS}`}
              d={path(s.values)}
            >
              <title>{s.label}</title>
            </path>
          ))}
        </svg>
      </div>
      <ul class="material-curves-legend" aria-label="Columns of the items">
        {chart.series.map((s, i) => (
          <li key={i}>
            <span
              class={`swatch table-series-${i % COLORS}`}
              aria-hidden="true"
            />
            {s.label}
          </li>
        ))}
      </ul>
    </>
  );
}
