// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Sample } from "../core/samples";
import { SampleCard } from "./SampleCard";

afterEach(cleanup);

const sample: Sample = {
  id: "plate",
  folder: "08_plate",
  title: "Plate with a hole",
  description: "A plate in plane strain.",
  topics: ["2D", "Script"],
  files: [],
  thumbnail: true,
};

describe("the card of a sample (#531)", () => {
  it("is one button over the card, named after the sample", () => {
    const onOpen = vi.fn();
    render(
      <ul>
        <SampleCard sample={sample} details onOpen={onOpen} />
      </ul>,
    );
    // no button of its own: the card is the button, the title stays a heading
    const [button] = screen.getAllByRole("button");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(button.getAttribute("aria-label")).toBe("Open Plate with a hole");
    expect(button.className).toBe("sample-open");
    expect(button.closest(".sample-card")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Plate with a hole" }),
    ).toBeTruthy();
    expect(screen.getByRole("list", { name: "Topics" }).textContent).toBe(
      "2DScript",
    );
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith(sample);
  });

  it("says that it opens, and the others wait", () => {
    const other = { ...sample, id: "other", title: "Other" };
    render(
      <ul>
        <SampleCard sample={sample} opening="plate" onOpen={() => {}} />
        <SampleCard sample={other} opening="plate" onOpen={() => {}} />
      </ul>,
    );
    expect(screen.getByRole("status").textContent).toBe("Opening …");
    for (const button of screen.getAllByRole("button"))
      expect((button as HTMLButtonElement).disabled).toBe(true);
    const [opening, waiting] = document.querySelectorAll(".sample-card");
    expect(opening.getAttribute("aria-busy")).toBe("true");
    expect(waiting.getAttribute("aria-busy")).toBeNull();
  });
});
