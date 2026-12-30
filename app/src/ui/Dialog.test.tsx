// @vitest-environment happy-dom
import { render } from "preact";
import { expect, it } from "vitest";
import { Dialog } from "./Dialog";

it("focuses its first field before the paint", () => {
  // preact's own render: that of the testing library runs all effects at once
  document.body.innerHTML = "<main></main>";
  render(
    <Dialog title="Material" onClose={() => {}}>
      <input value="material_1" />
      <input value="script" />
    </Dialog>,
    document.querySelector("main")!,
  );
  expect(document.activeElement).toBe(document.querySelector("input"));
});
