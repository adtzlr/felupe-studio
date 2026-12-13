// A Python script of an agent (#258, ADR 0015), of a mesh or of a material (ADR
// 0025): it runs with the rights of the user on this computer, so the user reads it
// and runs it, or not.
import { useState } from "preact/hooks";
import { Dialog } from "./Dialog";
import type { ScriptRequest } from "./useAgent";

export function ScriptConsent({ request }: { request: ScriptRequest }) {
  const [shown, setShown] = useState(false);
  return (
    <Dialog
      title="Python script from the agent"
      onClose={() => request.answer(false)}
    >
      <div class="script-consent">
        <p>
          The agent wrote the Python script <code>{request.name}</code>. It runs
          on this computer with your user permissions, like any program you
          start. Run it only if you trust it.
        </p>
        <button
          type="button"
          class="link"
          aria-expanded={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? "Hide script" : "Show script"}
        </button>
        {shown && <pre class="script-text">{request.content}</pre>}
        <div class="actions">
          <button
            type="button"
            class="button"
            onClick={() => request.answer(false)}
          >
            Don't run
          </button>
          <button
            type="button"
            class="button primary"
            onClick={() => request.answer(true)}
          >
            Run script
          </button>
        </div>
      </div>
    </Dialog>
  );
}
