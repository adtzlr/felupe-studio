import type { Token } from "../core/highlight";

/** The highlighted tokens of a line of Python. */
export function PythonTokens({ tokens }: { tokens: readonly Token[] }) {
  return (
    <code>
      {tokens.map((token, i) =>
        token.kind ? (
          <span key={i} class={`py-${token.kind}`}>
            {token.text}
          </span>
        ) : (
          token.text
        ),
      )}
    </code>
  );
}
