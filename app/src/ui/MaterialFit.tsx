// The fit of the parameters of a hyperelastic material on the measurements of the
// project (#646, ADR 0029): a checkbox per parameter, fitted or held, and per
// measurement, absolute or relative residuals, and the fitted values with their
// standard deviations, applied to the material or discarded. The curves of the
// fitted values are dashed in the chart until then.
import { LOAD_CASE_LABELS } from "../core/materialcurves";
import {
  type FitParameter,
  type FitResult,
  formatValue,
} from "../core/materialfit";
import type { MeasuredPoints } from "../core/measurements";

/** The state of a fit: its result for the material of its key, or its error. */
export type FitState =
  | { state: "idle" }
  | { state: "fitting" }
  | { state: "done"; result: FitResult }
  | { state: "error"; message: string };

/**
 * What is chosen for a fit: the checked or unchecked parameters and measurements by
 * their key and name, the others as by default, so a new measurement or a model of
 * other parameters is checked as by default.
 */
export interface FitChoice {
  parameters: Readonly<Record<string, boolean>>;
  measurements: Readonly<Record<string, boolean>>;
  relative: boolean;
}

/** Nothing chosen: every parameter and measurement as by default, absolute. */
export const DEFAULT_CHOICE: FitChoice = {
  parameters: {},
  measurements: {},
  relative: false,
};

/** True if a parameter is fitted: not an expression, checked or by default. */
export const isFitted = (p: FitParameter, choice: FitChoice): boolean =>
  !p.expression && (choice.parameters[p.key] ?? p.fitted);

/** True if a measurement is fitted on: checked, by default every one. */
export const isChosen = (m: MeasuredPoints, choice: FitChoice): boolean =>
  choice.measurements[m.name] ?? true;

interface Props {
  parameters: readonly FitParameter[];
  /** The read measurements of the project. */
  measured: readonly MeasuredPoints[];
  choice: FitChoice;
  onChoice: (choice: FitChoice) => void;
  fit: FitState;
  onFit: () => void;
  onApply: () => void;
  onDiscard: () => void;
  /** The unit of the stress of the model settings. */
  unit: string | undefined;
}

/** The keys of the parameters that are fitted. */
export const fittedKeys = (
  parameters: readonly FitParameter[],
  choice: FitChoice,
): string[] => parameters.filter((p) => isFitted(p, choice)).map((p) => p.key);

export function MaterialFit({
  parameters,
  measured,
  choice,
  onChoice,
  fit,
  onFit,
  onApply,
  onDiscard,
  unit,
}: Props) {
  const keys = fittedKeys(parameters, choice);
  const chosen = measured.filter((m) => isChosen(m, choice));
  const blocker = !keys.length
    ? "Choose at least one parameter to fit."
    : !chosen.length
      ? "Choose at least one measurement to fit on."
      : undefined;
  const fitting = fit.state === "fitting";
  return (
    <div class="material-fit" aria-label="Fit to measurements" role="group">
      <strong>Fit to measurements</strong>
      <div class="checks" role="group" aria-label="Fitted parameters">
        {parameters.map((p) => (
          <label
            key={p.key}
            class="check"
            title={
              p.expression
                ? `${p.label} is given by an expression: it is held.`
                : undefined
            }
          >
            <input
              type="checkbox"
              disabled={p.expression || fitting}
              checked={isFitted(p, choice)}
              onChange={(event) =>
                onChoice({
                  ...choice,
                  parameters: {
                    ...choice.parameters,
                    [p.key]: event.currentTarget.checked,
                  },
                })
              }
            />
            {p.label}
          </label>
        ))}
      </div>
      <div class="checks" role="group" aria-label="Measurements to fit on">
        {measured.map((m) => (
          <label key={m.name} class="check">
            <input
              type="checkbox"
              disabled={fitting}
              checked={isChosen(m, choice)}
              onChange={(event) =>
                onChoice({
                  ...choice,
                  measurements: {
                    ...choice.measurements,
                    [m.name]: event.currentTarget.checked,
                  },
                })
              }
            />
            {m.name}
            <span class="muted">{LOAD_CASE_LABELS[m.load_case]}</span>
          </label>
        ))}
      </div>
      <div class="material-fit-actions">
        <label class="check">
          <input
            type="checkbox"
            disabled={fitting}
            checked={choice.relative}
            onChange={(event) =>
              onChoice({ ...choice, relative: event.currentTarget.checked })
            }
          />
          Relative residuals
        </label>
        <button
          type="button"
          class="button"
          aria-disabled={blocker || fitting ? true : undefined}
          title={blocker ?? "Fit the checked parameters, hold the others"}
          onClick={() => !blocker && !fitting && onFit()}
        >
          {fitting ? "Fitting…" : "Fit parameters"}
        </button>
      </div>
      {fit.state === "error" && (
        <p class="warning">Not fitted: {fit.message}</p>
      )}
      {fit.state === "done" && (
        <FitSummary
          parameters={parameters}
          result={fit.result}
          unit={unit}
          onApply={onApply}
          onDiscard={onDiscard}
        />
      )}
    </div>
  );
}

/** The root mean square of the residuals: in the unit of the stress, or in %. */
function rms(result: FitResult, unit: string | undefined): string {
  if (result.relative) return `${formatValue(result.rms * 100)} %`;
  return unit ? `${formatValue(result.rms)} ${unit}` : formatValue(result.rms);
}

function FitSummary({
  parameters,
  result,
  unit,
  onApply,
  onDiscard,
}: {
  parameters: readonly FitParameter[];
  result: FitResult;
  unit: string | undefined;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const points = Object.values(result.points).reduce((a, b) => a + b, 0);
  return (
    <>
      <table class="material-fit-result">
        <thead>
          <tr>
            <th scope="col">Parameter</th>
            <th scope="col">Value</th>
            <th scope="col">Fitted</th>
          </tr>
        </thead>
        <tbody>
          {parameters
            .filter((p) => p.key in result.values)
            .map((p) => (
              <tr key={p.key}>
                <th scope="row">{p.label}</th>
                <td>{formatValue(p.value)}</td>
                <td>
                  {formatValue(result.values[p.key])}
                  <span class="muted"> ± {formatValue(result.std[p.key])}</span>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p class="muted">
        RMS of the {result.relative ? "relative " : ""}residuals{" "}
        {rms(result, unit)} of {points} points. The dashed curves are fitted.
      </p>
      {!result.success && <p class="warning">{result.message}</p>}
      <div class="material-fit-actions">
        <button type="button" class="button primary" onClick={onApply}>
          Apply
        </button>
        <button type="button" class="button" onClick={onDiscard}>
          Discard
        </button>
      </div>
    </>
  );
}
