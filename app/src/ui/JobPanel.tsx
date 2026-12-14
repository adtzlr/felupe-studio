import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import {
  exceptionOf,
  fraction,
  type Recovering,
  type JobProgress,
  type JobRun,
} from "../core/jobs";
import type { Command } from "../core/resolved";
import { curvePoint, formatValue as format } from "../core/results";
import type { ModelStore } from "../core/store";
import { AXES, curveQuantities } from "../core/curve";
import { describeSolver, roundoffNote } from "../core/solvers";
import { valueWithUnit } from "../core/units";

interface Props {
  run: JobRun;
  store: ModelStore;
  onDismiss: () => void;
  /** Show the results (switches to the Results workspace), if offered. */
  onShowResults?: () => void;
  /** Show the live results of a running job (#207), if offered. */
  onShowLive?: () => void;
}

const seconds = (time: number) => `${time.toFixed(time < 10 ? 2 : 1)} s`;

/** Whether a job of a command list retries substeps with a cutback. */
const usesCutback = (commands: readonly Command[]) =>
  commands.some((c) => c.command === "job.add" && c.cutback);

/** The default maximum number of Newton iterations of a substep in FElupe. */
const MAXITER = 16;

/** The linear solver of a job, if it is not the default (#203). */
const solverOf = (commands: readonly Command[], job: string | undefined) => {
  const cmd = commands.find((c) => c.command === "job.add" && c.name === job);
  return cmd?.command === "job.add" ? describeSolver(cmd) : undefined;
};

/** The maximum number of Newton iterations of a job (#133). */
const maxiterOf = (commands: readonly Command[], job: string | undefined) => {
  const cmd = commands.find((c) => c.command === "job.add" && c.name === job);
  return (cmd?.command === "job.add" && cmd.maxiter) || MAXITER;
};

/** A line of the running job that does not wrap, so the panel keeps its size. */
const Line = ({ text, class: name }: { text: string; class?: string }) => (
  <p class={`job-line ${name ?? ""}`.trim()} title={text || undefined}>
    {text || "\u00a0"}
  </p>
);

/**
 * The progress of the running job in a fixed number of lines (#108): the position,
 * the Newton iteration (empty between iterations) and, with a cutback, its retries.
 */
function Running({
  progress,
  cutback,
  maxiter,
  solver,
}: {
  progress: JobProgress;
  cutback: boolean;
  /** The maximum number of Newton iterations of the running job. */
  maxiter: number;
  /** The linear solver of the running job, if it is not the default (#203). */
  solver?: string;
}) {
  const percent = Math.round(fraction(progress) * 100);
  // the load factor that a cutback reached in the running substep (#647)
  const reached = Math.max(fraction(progress, true) * 100 - percent, 0);
  const { job, jobs, failed } = progress;
  const position = job
    ? `${jobs.length > 1 ? `Job ${jobs.indexOf(job) + 1} of ${jobs.length} · ` : ""}` +
      `Step ${progress.step} of ${progress.steps} · substep ${progress.substep} of ${progress.substeps}`
    : "Preparing model…";
  const newton =
    job && progress.iteration > 0
      ? `Newton iteration ${progress.iteration} of ${maxiter}` +
        (progress.fnorm !== null
          ? ` · residuals ${progress.fnorm.toExponential(2)}`
          : "") +
        (solver ? ` · ${solver}` : "")
      : "";
  const n = failed.length;
  const retries = n
    ? `Cutback: ${n === 1 ? "1 attempt" : `${n} attempts`} retried with smaller increments`
    : "Cutback: no retries";
  return (
    <>
      <div
        class="progress"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div style={{ width: `${percent}%` }} />
        {progress.recovering && (
          <div class="reached" style={{ width: `${reached}%` }} />
        )}
      </div>
      <Line text={position} />
      <Line text={newton} class="muted" />
      {progress.recovering ? (
        <Recovery progress={progress} recovering={progress.recovering} />
      ) : (
        (cutback || n > 0) && (
          <p
            class={`job-line ${n ? "warning" : "muted"}`}
            title={n ? failed.join("\n") : undefined}
          >
            {retries}
          </p>
        )
      )}
    </>
  );
}

/** An increment as a fraction of the substep, e.g. 1/64, or in percent. */
export function incrementText(increment: number): string {
  const parts = 1 / increment;
  if (Math.abs(parts - Math.round(parts)) < 1e-6 * parts)
    return `1/${Math.round(parts)}`;
  return `${Number((increment * 100).toPrecision(2))} %`;
}

/**
 * The progress of a substep that a cutback recovers (#647), in the line of the
 * cutback, short enough for the width of the panel (its substep is in the line of
 * the position): the load factor that its increments reached, as a small bar with
 * the attempted increment, and the cutbacks left down to the smallest increment. A
 * warning when at most one is left; the cutbacks so far are in its title.
 */
function Recovery({
  progress,
  recovering,
}: {
  progress: JobProgress;
  recovering: Recovering;
}) {
  const { load_factor, increment, cutbacks, left } = recovering;
  const percent = Math.floor(load_factor * 100);
  const text = incrementText(increment);
  const rest = `${left ? left : "none"} left down to the smallest increment`;
  const label = `Substep ${progress.substep}: ${percent} %, increment ${text}, ${rest}`;
  const title =
    `Substep ${progress.substep} is recovered by smaller increments: ` +
    `${cutbacks === 1 ? "1 cutback" : `${cutbacks} cutbacks`} so far, ${rest}.`;
  return (
    <p class={`job-line ${left <= 1 ? "warning" : "muted"}`} title={title}>
      Cutback: {percent} %{" "}
      <span
        class="substep-progress"
        role="progressbar"
        aria-label="Progress of the substep"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={label}
      >
        <span class="reached" style={{ width: `${load_factor * 100}%` }} />
        <span
          class="attempt"
          style={{
            left: `${load_factor * 100}%`,
            width: `${Math.min(increment, 1 - load_factor) * 100}%`,
          }}
        />
      </span>{" "}
      · increment {text}
    </p>
  );
}

/**
 * The warnings of the run, e.g. of a contact between bodies that detects no contact
 * (#462): notes, not errors, while it runs and after it.
 */
function Warnings({ progress }: { progress: JobProgress }) {
  return (
    <>
      {progress.warnings.map((warning) => (
        <p key={warning} class="warning" role="note">
          {warning}
        </p>
      ))}
    </>
  );
}

/**
 * The jobs that did not run again, as the chosen job starts from their end states
 * kept from a run before (#576).
 */
function Kept({ progress }: { progress: JobProgress }) {
  if (!progress.kept.length) return null;
  const names = progress.kept.join(", ");
  return (
    <p class="muted">
      Continued from the kept end of {names} (not solved again).
    </p>
  );
}

/** Failed attempts of substeps, retried with smaller increments (cutback). */
function Cutbacks({ progress }: { progress: JobProgress }) {
  const n = progress.failed.length;
  if (!n) return null;
  return (
    <p class="warning" title={progress.failed.join("\n")}>
      {n === 1 ? "1 attempt" : `${n} attempts`} did not converge, retried with
      smaller increments.
    </p>
  );
}

/**
 * Publish the height of the panel as `--job-panel-height` on its parent, so that the
 * overlays of the viewports stay above it where it spans the width (#128).
 */
function useHeightOnParent(ref: RefObject<HTMLElement | null>, shown: boolean) {
  useEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const set = () =>
      parent.style.setProperty(
        "--job-panel-height",
        `${element.getBoundingClientRect().height}px`,
      );
    set();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(set);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      parent.style.removeProperty("--job-panel-height");
    };
  }, [ref, shown]);
}

export function JobPanel({
  run,
  store,
  onDismiss,
  onShowResults,
  onShowLive,
}: Props) {
  const ref = useRef<HTMLElement>(null);
  useHeightOnParent(ref, run.state !== "idle");
  if (run.state === "idle") return null;
  // a job that runs as the start of the chosen one (#574)
  const chosen = run.state === "running" ? run.chosen : undefined;
  const asStart =
    chosen && run.progress.job && run.progress.job !== chosen
      ? `(start of ${chosen})`
      : "";
  const titles = {
    running: [`Solving ${run.progress.job ?? ""}`.trim(), asStart]
      .filter(Boolean)
      .join(" "),
    finished: "Solved",
    failed: "Solving failed",
    cancelled: "Cancelled",
  };
  return (
    <section ref={ref} class="job-panel" aria-label="Job">
      <div class="job-head">
        <h2 aria-live="polite">{titles[run.state]}</h2>
        {run.state !== "running" && (
          <button
            type="button"
            class="icon-button"
            aria-label="Close"
            onClick={onDismiss}
          >
            ×
          </button>
        )}
      </div>
      <Warnings progress={run.progress} />
      {(run.state === "running" || run.state === "finished") && (
        <Kept progress={run.progress} />
      )}
      {run.state === "running" && (
        <Running
          progress={run.progress}
          cutback={usesCutback(run.commands)}
          maxiter={maxiterOf(run.commands, run.progress.job)}
          solver={solverOf(run.commands, run.progress.job)}
        />
      )}
      {run.state === "running" && onShowLive && (
        <div class="actions">
          <button type="button" class="button" onClick={onShowLive}>
            Show live results
          </button>
        </div>
      )}
      {run.state === "finished" && (
        <>
          <ul class="job-results">
            {Object.entries(run.results).map(([name, result]) => {
              const q = curveQuantities(run.commands, name);
              // of a constraint in local coordinates, its first constrained
              // direction that moves (#421, #422)
              const preferred = q.preferred?.[1];
              const point = curvePoint(
                result,
                undefined,
                preferred && AXES.indexOf(preferred[1] as "x"),
              );
              const component =
                point && q.components["xyz".indexOf(point.axis)];
              const roundoff = roundoffNote(result.roundoff);
              return (
                <li key={name}>
                  <strong>{name}</strong>: {result.substeps}{" "}
                  {result.substeps === 1 ? "substep" : "substeps"} in{" "}
                  {seconds(result.time)}
                  {point && (
                    <>
                      <br />
                      <span class="muted">
                        Last substep: {q.u}
                        <sub>{component}</sub> ={" "}
                        {valueWithUnit(format(point.u), q.uUnit)}, {q.f}
                        <sub>{component}</sub> ={" "}
                        {valueWithUnit(format(point.f), q.fUnit)}
                      </span>
                    </>
                  )}
                  {roundoff && (
                    <>
                      <br />
                      <span
                        class={roundoff.warning ? "warning" : "muted"}
                        role={roundoff.warning ? "note" : undefined}
                      >
                        {roundoff.text}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <Cutbacks progress={run.progress} />
          {store.resolved !== run.commands && (
            <p class="muted">The model was changed after solving.</p>
          )}
          {onShowResults && (
            <div class="actions">
              <button
                type="button"
                class="button primary"
                onClick={onShowResults}
              >
                Show results
              </button>
            </div>
          )}
        </>
      )}
      {run.state === "failed" && (
        <>
          <p class="error">{exceptionOf(run.message)}</p>
          {run.message.includes("NewtonConvergenceError") && (
            <p>
              Use more increments in the ramp of the step, enable the cutback of
              the job or relax its tolerance.
            </p>
          )}
          <details>
            <summary>Python traceback</summary>
            <pre>{run.message}</pre>
          </details>
        </>
      )}
      {run.state === "cancelled" && (
        <p class="muted">The job was stopped and Python was reloaded.</p>
      )}
    </section>
  );
}
