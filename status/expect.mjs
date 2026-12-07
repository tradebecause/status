// A small stand-in for the parts of a test runner's expect that status/watch.test.ts uses, on node:test, so the
// repository needs no dependencies.
import assert from "node:assert/strict";
import { after, describe, it as nodeIt } from "node:test";

export { describe };
export const afterAll = after;
export const it = Object.assign((name, fn) => nodeIt(name, fn), {
  skipIf: (cond) => (name, fn) => nodeIt(name, { skip: Boolean(cond) }, fn),
});

const has = (a, b) => (typeof a === "string" ? a.includes(b) : Array.isArray(a) && a.some((x) => { try { assert.deepStrictEqual(x, b); return true; } catch { return x === b; } }));
const partial = (a, b) => b !== null && typeof b === "object" ? a !== null && typeof a === "object" && Object.keys(b).every((k) => partial(a[k], b[k])) : Object.is(a, b) || (() => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } })();

function matchers(v, neg) {
  const ok = (pass, msg) => assert.ok(neg ? !pass : pass, (neg ? "not: " : "") + msg);
  return {
    toBe: (e) => ok(Object.is(v, e), `${JSON.stringify(v)} to be ${JSON.stringify(e)}`),
    toEqual: (e) => ok((() => { try { assert.deepStrictEqual(v, e); return true; } catch { return false; } })(), `${JSON.stringify(v)} to equal ${JSON.stringify(e)}`),
    toBeNull: () => ok(v === null, `${JSON.stringify(v)} to be null`),
    toContain: (e) => ok(has(v, e), `${String(v).slice(0, 300)} to contain ${JSON.stringify(e)}`),
    toMatch: (re) => ok((re instanceof RegExp ? re : new RegExp(re)).test(String(v)), `${String(v).slice(0, 300)} to match ${re}`),
    toHaveLength: (n) => ok(v?.length === n, `length ${v?.length} to be ${n}`),
    toBeLessThan: (n) => ok(v < n, `${v} to be less than ${n}`),
    toMatchObject: (e) => ok(partial(v, e), `${JSON.stringify(v)} to match ${JSON.stringify(e)}`),
  };
}
export function expect(v) {
  return Object.assign(matchers(v, false), { not: matchers(v, true) });
}
