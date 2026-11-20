import { HarnessError } from "@ghostry/harness";
import { expect, test } from "bun:test";

/**
 * Every error's `name` is `"@ghostry/harness:<class>"`, so it identifies the
 * error where `instanceof` cannot. Each class is constructed directly, since
 * reaching some of them through the API takes a misbehaving runner.
 */
const errors: ReadonlyArray<readonly [string, HarnessError]> = [
  [
    "IntegrationKeyCollisionError",
    new HarnessError.IntegrationKeyCollisionError("db", "a", "b"),
  ],
  [
    "PrototypePollutionError",
    new HarnessError.PrototypePollutionError("__proto__", "a"),
  ],
  [
    "ReservedContextKeyError",
    new HarnessError.ReservedContextKeyError("row", "a"),
  ],
  ["EachTableError", new HarnessError.EachTableError("empty", "no rows")],
  [
    "ModifierUnsupportedError",
    new HarnessError.ModifierUnsupportedError("skipIf", ["skip"]),
  ],
  ["AmbientHookError", new HarnessError.AmbientHookError("beforeEach")],
  ["AsyncDescribeError", new HarnessError.AsyncDescribeError("suite")],
  [
    "IntegrationFrameResultError",
    new HarnessError.IntegrationFrameResultError("a", "undefined"),
  ],
  [
    "IntegrationFrameWrapperError",
    new HarnessError.IntegrationFrameWrapperError("a", "number"),
  ],
  [
    "IntegrationFrameYieldError",
    new HarnessError.IntegrationFrameYieldError("a"),
  ],
  [
    "ConformanceError",
    new HarnessError.ConformanceError("check", "expected", "actual"),
  ],
  [
    "AttestationError",
    new HarnessError.AttestationError("definite", undefined, "a", "b"),
  ],
];

test.each(errors)("%s is named with the package prefix", (name, error) => {
  expect(error).toBeInstanceOf(HarnessError);
  expect(error.name).toBe(`@ghostry/harness:${name}`);
  expect(error.constructor.name).toBe(name);
});

test("every subclass is covered", () => {
  const exported = Object.keys(HarnessError).sort();
  expect(errors.map(([name]) => name).sort()).toEqual(exported);
});
