// A number that is applied when it is entered, by Enter or by leaving the field.
// The typed text is kept until then, also when its form is rendered again.
import { useState } from "preact/hooks";

interface Props {
  value: number;
  title: string;
  /** Takes the entered number, or ignores it: then the field shows `value` again. */
  onEnter: (value: number) => void;
}

export function NumberInput({ value, title, onEnter }: Props) {
  const [text, setText] = useState<string>();
  return (
    <input
      type="number"
      min={0}
      step="any"
      value={text ?? String(value)}
      title={title}
      onInput={(event) => setText(event.currentTarget.value)}
      onChange={(event) => {
        setText(undefined);
        onEnter(Number(event.currentTarget.value));
      }}
    />
  );
}
