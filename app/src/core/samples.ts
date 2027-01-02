// The sample models of the app. Every folder of app/samples (or SAMPLES_DIR) describes
// itself by its sample.json. The app loads their list `samples/index.json` at runtime,
// so a deployment may have samples of its own.
import type { Command } from "./commands";
import { SUFFIX } from "./files";
import { projectFileNames } from "./kinds";

export interface Sample {
  id: string;
  /** The folder of the sample in the folder of samples, e.g. `08_engine-mount`. */
  folder: string;
  title: string;
  description: string;
  /** Short labels of what the sample shows. */
  topics: string[];
  /** The files next to the project: mesh files, scripts and measurements. */
  files: string[];
  /** The sample has a picture of its own (else a placeholder). */
  thumbnail: boolean;
}

/** The list of the samples, next to their folders. */
export const INDEX = "samples/index.json";

/**
 * The samples of the app: its `samples/index.json`. Without one, or with one that
 * cannot be read, the app has no samples.
 */
export async function loadSamples(
  base: string,
  get: typeof fetch = (...args) => fetch(...args),
): Promise<readonly Sample[]> {
  try {
    const response = await get(new URL(INDEX, base).href);
    if (!response.ok) return [];
    const list: unknown = await response.json();
    return Array.isArray(list) ? (list as Sample[]) : [];
  } catch {
    return [];
  }
}

/** The URL of a file of a sample. */
export const sampleUrl = (sample: Sample, file: string, base: string) =>
  new URL(`samples/${sample.folder}/${file}`, base).href;

/** A neutral picture of a sample without one: a cube on a grey card. */
export const PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">
<rect width="160" height="100" fill="#8a94a3" fill-opacity="0.12"/>
<g fill="none" stroke="#8a94a3" stroke-width="2" stroke-linejoin="round">
<polygon points="80,26 104,38 80,50 56,38"/>
<polyline points="56,38 56,62 80,74 104,62 104,38"/>
<line x1="80" y1="50" x2="80" y2="74"/>
</g>
</svg>
`;

/** The URL of the picture of a sample (made by scripts/make_samples.py). */
export const thumbnailUrl = (sample: Sample, base: string) =>
  sample.thumbnail
    ? sampleUrl(sample, "thumbnail.svg", base)
    : `data:image/svg+xml,${encodeURIComponent(PLACEHOLDER)}`;

/**
 * The files next to the project of a sample: those that its commands name
 * (`projectFileNames()`), or undefined if its text is no list of commands.
 */
function filesOfProject(text: string): string[] | undefined {
  try {
    const commands: unknown = (JSON.parse(text) as { commands?: unknown })
      ?.commands;
    if (!Array.isArray(commands)) return undefined;
    return projectFileNames(commands as Command[]).filter(
      (file) => typeof file === "string",
    );
  } catch {
    return undefined;
  }
}

/**
 * The project file of a sample and the files that it names. They are those of the
 * project, not of the list, which may be older (cached, or loaded before a deployment).
 * For a project that cannot be read, the files of the list: opening it shows the error.
 */
export async function sampleFiles(
  sample: Sample,
  base: string,
  get: typeof fetch = fetch,
): Promise<File[]> {
  const load = async (file: string, name = file) => {
    const response = await get(sampleUrl(sample, file, base));
    if (!response.ok) {
      throw new Error(
        `${file} of the sample could not be loaded (${response.status}).`,
      );
    }
    return new File([await response.blob()], name);
  };
  const project = await load("model.felupe.json", `${sample.id}${SUFFIX}`);
  const files = filesOfProject(await project.text()) ?? sample.files;
  return [project, ...(await Promise.all(files.map((file) => load(file))))];
}
