/** The file name of a wheel of PyPI, pure-Python by default, see wheels.js. */
export function wheelFile(name: string, version: string, tag?: string): string;
/** The name of a package in the file name of its wheel, see wheels.js. */
export function normalizedName(name: string): string;
