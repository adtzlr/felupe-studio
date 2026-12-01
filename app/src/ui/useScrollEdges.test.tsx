// @vitest-environment happy-dom
import { render } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/preact";
import { setEdges, useScrollEdges } from "./useScrollEdges";

afterEach(cleanup);

/** A row with the sizes that a layout would give it. */
function row(scrollLeft: number, clientWidth: number, scrollWidth: number) {
  const element = document.createElement("div");
  Object.defineProperties(element, {
    scrollLeft: { value: scrollLeft },
    clientWidth: { value: clientWidth },
    scrollWidth: { value: scrollWidth },
  });
  setEdges(element);
  return element;
}

describe("the edges of a row that scrolls sideways (#502)", () => {
  it("marks the edge that has more behind it", () => {
    // cut off at its end, in the middle, at its end, and not cut off
    const marks = (e: HTMLElement) => [e.dataset.moreStart, e.dataset.moreEnd];
    expect(marks(row(0, 300, 600))).toEqual(["false", "true"]);
    expect(marks(row(100, 300, 600))).toEqual(["true", "true"]);
    expect(marks(row(300, 300, 600))).toEqual(["true", "false"]);
    expect(marks(row(0, 300, 300))).toEqual(["false", "false"]);
    // a pixel of rounding does not count
    expect(marks(row(1, 300, 301))).toEqual(["false", "false"]);
  });

  it("is set on the row of a component", () => {
    function Row() {
      const ref = useScrollEdges<HTMLDivElement>();
      return <div ref={ref} data-testid="row" />;
    }
    const { getByTestId } = render(<Row />);
    expect(getByTestId("row").dataset.moreStart).toBe("false");
    expect(getByTestId("row").dataset.moreEnd).toBe("false");
  });
});
