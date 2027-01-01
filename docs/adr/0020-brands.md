# 0020 Brands: own deployments

- Status: Accepted
- Date: 2026-11-19

## Context

An institute or a company wants to run FElupe Studio under its own name, e.g. on an intranet without internet access, with its own samples and links, and wants to follow the releases of felupe-studio. A fork drifts from them. The name, the links, the source of Pyodide and the keys of the browser storage are constants of the code.

## Decision

- **A brand is a folder, given at build time:** `BRAND_DIR=~/my-brand npm run build`. Its `brand.json` sets the name, the logo and icons, the accent colors, the links, the samples, the source of Pyodide, the prefix of the browser storage and a few defaults. A schema validates it, and an invalid brand fails the build. [Your own deployment](../deployment.md) describes the fields.
- **A brand inherits no identity from upstream.** The name, the logo, the storage and the links for help, issues and source are required. So a missing link never sends the issues of a company upstream. Only technical options have defaults.
- **The build writes the brand into static files.** The brand is a JSON block of `index.html`, the one source for the app and for `felupe-studio serve`.
- **felupe-studio is the default brand** (`app/brand/`), so every build of it tests the mechanism.
- **The identity of upstream is no brand:** *based on FElupe Studio* with the license in *About*, the header of the generated script, and the name of the Python package.
- **A brand has its own browser storage** by its prefix, so two brands on one origin keep their data apart.
- **Pyodide may be self-hosted:** the build downloads and checks its files, and the deployment needs no internet access. The default is the CDN.
- **The repository of a brand** has only the brand folder and a CI file, which builds a release tag of felupe-studio. Templates for GitLab and GitHub are in `brands/`.
- **Projects stay compatible:** a brand changes neither the schema nor the project files nor the materials.

## Consequences

- `brand.json`, `BRAND_DIR` and the templates are an interface for others. An addition keeps `brand_version`; another change raises it, and the build says what to change.
- Upstream maintains the templates and an example brand. The CI builds it and checks it in a browser without internet access.
- A deployment needs a build with Node.
- A self-hosted Pyodide makes a deployment larger by tens of megabytes.
- Themes, plugins and switches of features are no part of a brand.

## Alternatives

- **The released wheel branded at runtime** (`serve --brand <folder>`): no build, but it brands only the local runtime, not a hosted page.
- **A static copy made from the wheel:** the wheel has no wheels for Pyodide, and the name is compiled into the bundle.
- **A `brand.json` fetched at runtime:** the title and the icons would be wrong until it loads, an invalid brand would fail in the browser of a user, and a self-hosted Pyodide needs a build anyway.
- **A fork:** drifts from the releases, with more work for both sides.
- **A Python package with a name of its own:** would not replace `felupe-studio`, and would take a name that is free on PyPI (dependency confusion).

## Amendments

- 2026-11-21: An accent color for the light theme, and a default theme.
- 2026-12-08: A brand may add commands of its own name beside `felupe-studio` and `felupe-studio-mcp` to its wheel.
- 2027-01-01: FElupe Studio itself is deployed twice, the last release and below `/latest/` the version of `main`. The latter is a brand (`app/brand-latest/`), so the two keep their data apart. A brand may keep its page out of search engines.
