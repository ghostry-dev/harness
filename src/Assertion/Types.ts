/**
 * Compile-time assertions for type tests. A failing one is a `tsc` error, so a
 * wrong type surfaces in `typecheck` rather than passing silently:
 *
 * ```ts
 * export type Assertions = [
 *   Expect<Equals<ReturnType<typeof parse>, Node>>,
 *   Expect<Extends<Built, { id: number }>>,
 * ];
 * ```
 *
 * The tuple is exported so `noUnusedLocals` does not reject it. Where the type
 * under test exists only inside a function body, such as a value narrowed by an
 * assertion, a call to a generic function whose type parameter extends `true`
 * does the same job.
 *
 * @module
 */

/**
 * `true` when `$A` and `$B` are the same type, else `false`.
 *
 * It compares two deferred generic signatures rather than checking `extends` in
 * both directions. TypeScript relates those signatures only when the two types
 * are identical, so it tells `any` from everything else and `readonly` and
 * optional members from their absence, all of which a mutual `extends` lets
 * through. It also skips the structural walk an assignability check makes,
 * which keeps an assertion over a large recursive type within TypeScript 5's
 * instantiation budget.
 */
export type Equals<$A, $B> =
  (<$T>() => $T extends $A ? 1 : 2) extends <$T>() => $T extends $B ? 1 : 2
    ? true
    : false;

/**
 * `true` when `$A` is assignable to `$B`, else `false`: the one-way check, for
 * when {@link Equals} is stricter than the claim, as with an irrelevant `& {}`
 * on an otherwise identical type. Not distributive, so a union `$A` gives one
 * answer for the whole union rather than `boolean`.
 */
export type Extends<$A, $B> = [$A] extends [$B] ? true : false;

/**
 * Accepts only `true`, so `Expect<Equals<A, B>>` is a compile error unless the
 * two types are the same.
 */
export type Expect<$T extends true> = $T;
