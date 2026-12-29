// A sample as a card with its picture. A button over the whole card opens it, so the
// title stays a heading and the topics stay a list for screen readers.
import { type Sample, thumbnailUrl } from "../core/samples";

interface Props {
  sample: Sample;
  /** The sample that is being opened, if any (disables the others). */
  opening?: string;
  onOpen: (sample: Sample) => void;
  /** Show the description and the topics (the dialog), or the title only. */
  details?: boolean;
}

export function SampleCard({ sample, opening, onOpen, details }: Props) {
  const busy = opening === sample.id;
  return (
    <li
      class={details ? "sample-card detailed" : "sample-card"}
      aria-busy={busy || undefined}
    >
      <img
        class="sample-thumbnail"
        src={thumbnailUrl(sample, document.baseURI)}
        alt=""
        width={160}
        height={100}
      />
      <div class="sample-text">
        <h3 id={`sample-${sample.id}`}>{sample.title}</h3>
        {details && <p class="muted">{sample.description}</p>}
        {details && (
          <ul class="topics" aria-label="Topics">
            {sample.topics.map((topic) => (
              <li key={topic}>{topic}</li>
            ))}
          </ul>
        )}
        {busy && (
          <span class="sample-opening" role="status">
            Opening…
          </span>
        )}
      </div>
      <button
        type="button"
        class="sample-open"
        aria-label={`Open ${sample.title}`}
        title={`Open ${sample.title}`}
        disabled={opening !== undefined}
        onClick={() => onOpen(sample)}
      />
    </li>
  );
}
