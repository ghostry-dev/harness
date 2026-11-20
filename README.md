<div align="center">

<picture><img src="https://docs.ghostry.dev/logo.png" alt="ghostry" width="96" height="96"></picture>

# @ghostry/harness

**Run integrations around every test, on any Jest-compatible runner.**

The same API on every runner — bun, vitest, jest, mocha, or `node:test` — with integrations that hook into each test, and features of its own, such as `attest` (assertions that also narrow TypeScript types). You hand it your runner's module, so it imports no runner itself and has zero runtime dependencies.

[![npm](https://img.shields.io/badge/npm-ffffff.svg?style=for-the-badge&color=000000&logo=npm&logoColor=CB3837)](https://www.npmjs.com/package/@ghostry/harness)
[![npmx](https://img.shields.io/badge/npmx-ffffff.svg?style=for-the-badge&color=000000&logo=data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiPz4KPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNTMiIGhlaWdodD0iMTUzIiB2ZXJzaW9uPSIxLjEiIHZpZXdCb3g9IjAgMCAxNTMgMTUzIj4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgxNi43MDQgOS45ODI3KSI+CiAgICA8cGF0aCBkPSJtMC45MzQ3NiA5Ny4yMDVoMjQuMDgxdjIzLjY5M2gtMjQuMDgxeiIgZmlsbD0iI2ZmZiI+PC9wYXRoPgogICAgPHBhdGggZD0ibTEwMy4xMi05LjIzMDctMy42MjExIDEwLjI0Ni00Ni4zMDkgMTMxLTMuNjIxMSAxMC4yNDZoMTUuNTM3bDMuNjIxMS0xMC4yNDYgMTEuNzE3LTMzLjE0OCAzOC4yMTEtMTA4LjF6IiBmaWxsPSIjNTFjOGZjIj48L3BhdGg+CiAgPC9nPgo8L3N2Zz4K&logoColor=51C8FC)](https://npmx.dev/package/@ghostry/harness)
[![jsr](https://img.shields.io/badge/jsr-ffffff?style=for-the-badge&color=000000&logo=jsr&logoColor=F7DF1E)](https://jsr.io/@ghostry/harness)
[![github](https://img.shields.io/badge/github-ffffff?style=for-the-badge&color=000000&logo=github&logoColor=ffffff)](https://github.com/ghostry-dev/harness)
<picture><img alt="typescript" src="https://img.shields.io/badge/typescript-ffffff?style=for-the-badge&color=000000&logo=typescript&logoColor=3178C6"></picture>
<picture><img alt="bun" src="https://img.shields.io/badge/bun-ffffff?style=for-the-badge&color=000000&logo=bun&logoColor=FBF0DF"></picture>
<picture><img alt="node" src="https://img.shields.io/badge/node-ffffff?style=for-the-badge&color=000000&logo=nodedotjs&logoColor=5FA04E"></picture>

[**Documentation**](https://docs.ghostry.dev/harness) &nbsp;·&nbsp; [**Guides**](https://docs.ghostry.dev/harness/guides/integrations) &nbsp;·&nbsp; [**API Reference**](https://docs.ghostry.dev/harness/reference/api)

</div>

> [!WARNING]
> v0 is in active development, and breaking changes occur frequently. Read the [changelog](https://docs.ghostry.dev/harness/changelog/harness) before every update.

## Install

```bash
npm install @ghostry/harness
```

## Example

Wrap your runner once, in a setup module every test file imports:

```ts
import { initialize as initializeFabricator } from "@ghostry/fabricator";
import { integration as fabricatorIntegration } from "@ghostry/fabricator/harnessing";
import { initialize, type Attest } from "@ghostry/harness";
import * as framework from "bun:test";

export const fabricator = initializeFabricator({
  clock: new Date("2024-01-01T00:00:00Z"),
});

export const harness = initialize({
  framework,
  integrations: [fabricatorIntegration(fabricator)],
});
export const { describe, it, expect } = harness;
export const attest: Attest = harness.attest;
```

Tests then use `describe`, `it`, and `expect` as they always have. Each body also receives a `context` with whatever the integrations contribute, scoped to that test's path, so data stays the same from run to run and file to file.

See the [docs site](https://docs.ghostry.dev/harness) for the full guide.

## Integrations are one generator

An integration's `frame` is the whole per-test lifecycle. Setup runs before the `yield`, the test body runs at it, and teardown runs after it, so a `try`/`finally` means exactly what it looks like, even around an async body:

```ts
*frame() {
  const tx = openTransaction();
  try {
    yield;
  } finally {
    tx.rollback();
  }
}
```

Yield a wrapper instead to run the body inside a scope of your own, such as an `AsyncLocalStorage` context or a pooled connection. See [Writing integrations](https://docs.ghostry.dev/harness/guides/integrations).

## Assertions that narrow

`expect(user.address).toBeDefined()` can't tell TypeScript anything, so the next line reaches for `!` or a cast. `attest` checks with your runner's own matchers and narrows in the same call:

```ts
attest.definite(user.address);
expect(user.address.city).toBe("Paris");

const error = attest.throws(ParseError, () => parse("{"));
expect(error.offset).toBe(1);
```

See [Attest](https://docs.ghostry.dev/harness/guides/attest).

## Proof your runner works

A conformance suite checks that your runner behaves the way harness assumes, so compatibility is something you test in your own environment rather than a list of runners that happened to work:

```ts
import { conformance } from "@ghostry/harness/conformance";
import * as framework from "bun:test";

conformance(framework);
```

See [Conformance](https://docs.ghostry.dev/harness/guides/conformance) and [Runners](https://docs.ghostry.dev/harness/guides/runners).

## License

[MIT](LICENSE) © Patrick Rebsch
