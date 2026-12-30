// Help ▸ About: the versions of the app and of the Python packages, the load
// time, the license and the links of the project.
import {
  APP_NAME,
  formatVersion,
  IS_UPSTREAM,
  LINKS,
  REPOSITORY,
} from "../app";
import { UPSTREAM } from "../brand";
import type { Capabilities } from "../core/capabilities";
import { Fragment } from "preact";
import { Dialog } from "./Dialog";
import { otherVersion, type Runtime, runtimeError } from "./hooks";

interface Props {
  runtime: Runtime;
  onClose: () => void;
}

/**
 * The version of a wheel of the app, e.g. "5.3.5" of "wheels/meshio-5.3.5-py3…". The
 * name of the package is normalized like in the file name of its wheel, e.g.
 * felupe-contact of "wheels/felupe_contact-0.1.0-py3…".
 */
export function wheelVersion(
  name: string,
  wheels: string[] = [...__WHEELS__, ...Object.values(__LAZY_WHEELS__)],
): string | undefined {
  const normalized = name.toLowerCase().replace(/[-_.]+/g, "_");
  for (const wheel of wheels) {
    const file = wheel.split("/").pop() ?? "";
    const [package_, version] = file.split("-");
    if (package_ === normalized) return version;
  }
  return undefined;
}

/** The version of PyPardiso of the local runtime, e.g. "0.4.7 (double precision)". */
export function pardisoText(capabilities: Capabilities | undefined): string {
  const pardiso = capabilities?.pardiso;
  if (!pardiso) return "not installed";
  return `${pardiso.version} (${pardiso.single ? "single and double" : "double"} precision)`;
}

/** The version of felupe-faer of the local runtime, e.g. "0.1.1". */
export function faerText(capabilities: Capabilities | undefined): string {
  return capabilities?.faer?.version ?? "not installed";
}

export function AboutDialog({ runtime, onClose }: Props) {
  const ready = runtime.state === "ready" ? runtime.ready : undefined;
  const other = otherVersion(runtime);
  // the whole message of Python that could not be loaded, of Details
  const error = runtimeError(runtime);
  // the local runtime: the packages of the Python of this computer
  const rows: [string, string | undefined][] = runtime.local
    ? [
        ["Runtime", "Python of this computer (felupe-studio serve)"],
        ["felupe-studio", ready?.versions.felupe_studio],
        ["FElupe", ready?.versions.felupe],
        // the contact between bodies
        ["felupe-contact", ready?.versions.felupe_contact],
        ["Python", ready?.versions.python],
        ["NumPy", ready?.versions.numpy],
        ["SciPy", ready?.versions.scipy],
        // the solver PARDISO of a job, with or without single precision
        ["PyPardiso", ready && pardisoText(ready.capabilities)],
        // the solver faer of a job
        ["felupe-faer", ready && faerText(ready.capabilities)],
      ]
    : [
        ["FElupe", ready?.versions.felupe ?? __FELUPE_VERSION__],
        ["Python", ready?.versions.python],
        ["Pyodide", ready?.versions.pyodide ?? __PYODIDE_VERSION__],
        ["NumPy", ready?.versions.numpy],
        ["SciPy", ready?.versions.scipy],
        ["meshio", wheelVersion("meshio")],
        ["tensortrax", wheelVersion("tensortrax")],
        // loaded for the contact between bodies only, like tensortrax
        ["felupe-contact", wheelVersion("felupe-contact")],
        // the solver faer of a job, a wheel for WebAssembly
        ["felupe-faer", wheelVersion("felupe-faer")],
      ];
  return (
    <Dialog
      title={APP_NAME}
      subtitle={`Version ${formatVersion(__APP_VERSION__)}`}
      onClose={onClose}
    >
      <div class="about">
        <p>
          {runtime.local
            ? "A graphical modeling environment for FElupe, served by felupe-studio serve. Python runs locally, and every object of a model is a FElupe object. No data leaves this computer."
            : "A graphical modeling environment for FElupe that runs entirely in the browser. Every object of a model is a FElupe object. No data is uploaded."}
        </p>
        {error && (
          <div class="about-error" role="alert">
            <p class="error">{error.message}</p>
            {error.hint && (
              <p class="muted">
                {/* the command in one piece, not broken at its hyphen */}
                {error.hint.split("felupe-studio serve").map((part, i) => (
                  <Fragment key={part}>
                    {i > 0 && <code>felupe-studio serve</code>}
                    {part}
                  </Fragment>
                ))}
              </p>
            )}
          </div>
        )}
        {other && (
          <p class="warning" role="note">
            The runtime package felupe-studio {other} differs from this app (
            {formatVersion(__APP_VERSION__)}). Rebuild the app or update the
            package.
          </p>
        )}
        <dl class="summary" aria-label="Versions">
          {rows.map(([name, version]) => (
            <>
              <dt>{name}</dt>
              <dd>{version ?? "…"}</dd>
            </>
          ))}
          <dt>Load time</dt>
          <dd>
            {runtime.state === "ready"
              ? `${runtime.seconds.toFixed(1)} s`
              : runtime.state === "loading"
                ? "Loading Python…"
                : runtime.local
                  ? "Local Python not reachable"
                  : "Python could not be loaded"}
          </dd>
        </dl>
        {/* a brand is based on FElupe Studio (ADR 0020) */}
        {!IS_UPSTREAM && (
          <p class="muted">
            Based on{" "}
            <a href={REPOSITORY} target="_blank" rel="noopener">
              {UPSTREAM}
            </a>{" "}
            {formatVersion(__APP_VERSION__)}.
          </p>
        )}
        <p class="muted">
          Licensed under{" "}
          <a href={LINKS.license} target="_blank" rel="noopener">
            GPL-3.0-or-later
          </a>
          , like FElupe. Fonts: IBM Plex,{" "}
          <a
            href="./assets/ibm-plex-LICENSE.txt"
            target="_blank"
            rel="noopener"
          >
            SIL Open Font License 1.1
          </a>
          .
        </p>
        <ul class="about-links">
          <li>
            <a href={LINKS.source} target="_blank" rel="noopener">
              Source code
            </a>
          </li>
          <li>
            <a href={LINKS.felupe} target="_blank" rel="noopener">
              FElupe documentation
            </a>
          </li>
          <li>
            <a href="./spike.html" target="_blank" rel="noopener">
              Pyodide benchmark
            </a>
          </li>
        </ul>
      </div>
    </Dialog>
  );
}
