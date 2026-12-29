// The file name of a wheel of PyPI: pure Python by default, or of a tag, e.g. of
// felupe-faer for Pyodide. The name of the package is normalized: felupe-contact 0.1.0
// is felupe_contact-0.1.0-py3-none-any.whl.

/**
 * @param {string} name The name of the package in config.wheels, e.g. felupe-contact.
 * @param {string} version Its version, e.g. 0.1.0.
 * @param {string} [tag] The tag of the wheel, e.g.
 *   cp311-abi3-pyemscripten_2026_0_wasm32 (default: py3-none-any).
 * @returns {string} The file name of the wheel.
 */
export function wheelFile(name, version, tag = "py3-none-any") {
  return `${normalizedName(name)}-${version}-${tag}.whl`;
}

/**
 * @param {string} name The name of a package, e.g. felupe-contact.
 * @returns {string} The name in the file name of its wheel, e.g. felupe_contact.
 */
export function normalizedName(name) {
  return name.toLowerCase().replace(/[-_.]+/g, "_");
}
