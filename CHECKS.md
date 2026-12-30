# Repository checks

Use Node 26. Run `bash .github/check.sh` (or `npm run check`) from the repository root. The same command runs on pull requests and pushes to main.

| Check | Scope | Gate |
| --- | --- | --- |
| Prettier | all TypeScript | no differences |
| oxlint | the repository | no errors or warnings, no `any`, no `@ts-` comments |
| tsc | app, tests and config | strict, no errors |
| type-coverage | app, tests and config | 100%, strict mode |
| Vitest with V8 coverage | every file in `src/`, imported or not | 100% statements, branches, functions and lines |
| Vite | production bundle | builds |
| `bash -n` | shell scripts | valid syntax |

`src/env.d.ts` is outside coverage because it holds only types. There are no other exclusions.

The tests run offline. `tests/setup.ts` refuses every network request that a test does not stub, and gives each test its own `localStorage`. Screens run in jsdom with the real focus engine and the real API client. A stub stands in for the server, the `<video>` element's playback and hls.js.

Not checked here: layout and real playback in a browser or on a TV, the behavior of `scripts/*.sh`, and Tizen packaging, which needs a Samsung certificate.

Type coverage measures named values. It does not validate incoming JSON or prove that casts are safe. The check scans raw source for suppression directives.
