# 0002 Frontend stack

- Status: Accepted
- Date: 2026-11-09

## Context

The app is a static site (GitHub Pages, no server). It should load fast, be typed, and be easy for contributors.

## Decision

- TypeScript and Vite.
- Preact for the user interface; no larger framework and no library of components.
- Vitest for unit tests, ESLint and Prettier for linting and formatting.

## Consequences

- One build tool, one test runner, a small bundle.
- The components are written by hand. The ribbon and the property forms are generated from the command schema ([ADR 0003](0003-command-interpretation.md)).

## Alternatives

- **React, Vue or Svelte:** more ecosystem, but more bundle and lock-in than needed.
- **No build step:** no typing, harder to test.

## Amendments

- 2026-12-30: Preact is used for the whole user interface, not only for the browser tree and the panels. The app has done so since its first version.
