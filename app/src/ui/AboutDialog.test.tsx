// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import {
  AboutDialog,
  faerText,
  pardisoText,
  wheelVersion,
} from "./AboutDialog";
import { type Runtime, runtimeText } from "./hooks";

afterEach(cleanup);

describe("about", () => {
  it("reads the versions of the wheels", () => {
    const wheels = [
      "wheels/felupe-12.0.0-py3-none-any.whl",
      "wheels/meshio-5.3.5-py3-none-any.whl",
    ];
    expect(wheelVersion("meshio", wheels)).toBe("5.3.5");
    expect(wheelVersion("tensortrax", wheels)).toBeUndefined();
    expect(wheelVersion("tensortrax")).toMatch(/^\d+\.\d+/);
  });

  it("reads the version of a wheel by its normalized name (#461)", () => {
    const wheels = ["wheels/felupe_contact-0.1.0-py3-none-any.whl"];
    expect(wheelVersion("felupe-contact", wheels)).toBe("0.1.0");
    expect(wheelVersion("felupe_contact", wheels)).toBe("0.1.0");
    // the pinned lazy wheel of the app
    expect(wheelVersion("felupe-contact")).toMatch(/^\d+\.\d+/);
  });

  it("describes the app (#358)", () => {
    const { unmount } = render(
      <AboutDialog runtime={{ state: "loading" }} onClose={() => {}} />,
    );
    expect(
      screen.getByText(
        "A graphical modeling environment for FElupe that runs entirely in the browser.",
        { exact: false },
      ),
    ).toBeTruthy();
    unmount();
    render(
      <AboutDialog
        runtime={{ state: "loading", local: true }}
        onClose={() => {}}
      />,
    );
    expect(
      screen.getByText(
        "A graphical modeling environment for FElupe, served by felupe-studio serve",
        { exact: false },
      ),
    ).toBeTruthy();
  });
});

describe("PyPardiso of the local runtime (#308)", () => {
  it("says its version and its precisions", () => {
    expect(pardisoText(undefined)).toBe("not installed");
    expect(pardisoText({ runtime: "python" })).toBe("not installed");
    expect(
      pardisoText({
        runtime: "python",
        pardiso: { version: "0.4.7", single: false },
      }),
    ).toBe("0.4.7 (double precision)");
    expect(
      pardisoText({
        runtime: "python",
        pardiso: { version: "0.5.0", single: true },
      }),
    ).toBe("0.5.0 (single and double precision)");
  });
});

describe("felupe-faer (#617)", () => {
  it("is a wheel for WebAssembly of the app", () => {
    const wheels = [
      "wheels/felupe_faer-0.1.1-cp311-abi3-pyemscripten_2026_0_wasm32.whl",
    ];
    expect(wheelVersion("felupe-faer", wheels)).toBe("0.1.1");
  });

  it("says the version of the local runtime", () => {
    expect(faerText(undefined)).toBe("not installed");
    expect(faerText({ runtime: "python" })).toBe("not installed");
    expect(faerText({ runtime: "python", faer: { version: "0.1.1" } })).toBe(
      "0.1.1",
    );
  });
});

describe("the local runtime (#240)", () => {
  const local = (felupe_studio = __APP_VERSION__): Runtime => ({
    state: "ready",
    local: true,
    seconds: 1.25,
    ready: {
      versions: {
        python: "3.13.1",
        felupe: "12.1.0",
        numpy: "2.5",
        scipy: "1.18",
        felupe_studio,
        runtime: "python",
      },
      timings: { pyodide: 0, packages: 0, felupe: 1, total: 1 },
    },
  });

  it("is named in the status bar", () => {
    expect(runtimeText({ state: "loading", local: true })).toBe(
      "Starting the local Python …",
    );
    expect(runtimeText(local())).toBe(
      "FElupe 12.1.0 ready, local Python 3.13.1 (1.3 s)",
    );
    expect(runtimeText(local("0.0.1"))).toBe(
      `FElupe 12.1.0 ready, local Python 3.13.1 (1.3 s) · package 0.0.1, app ${__APP_VERSION__}`,
    );
    // an error in short; the whole message is behind Details (#526)
    expect(
      runtimeText({ state: "error", local: true, message: "Not reachable." }),
    ).toBe("The local Python is not reachable");
    expect(runtimeText({ state: "error", message: "offline" })).toBe(
      "Python could not be loaded",
    );
    expect(runtimeText({ state: "loading" })).toBe(
      "Loading Python and FElupe …",
    );
  });

  it("shows its versions, and a package of another version", () => {
    render(<AboutDialog runtime={local("0.0.1")} onClose={() => {}} />);
    const versions = screen.getByLabelText("Versions").textContent;
    expect(versions).toContain(
      "RuntimePython of this computer (felupe-studio serve)",
    );
    expect(versions).toContain("felupe-studio0.0.1");
    // the solver PARDISO of a job (#308)
    expect(versions).toContain("PyPardisonot installed");
    // the solver faer of a job (#617)
    expect(versions).toContain("felupe-faernot installed");
    expect(versions).not.toContain("Pyodide");
    expect(screen.getByRole("note").textContent).toContain(
      "The package felupe-studio 0.0.1 of the runtime differs from this app",
    );
  });
});
