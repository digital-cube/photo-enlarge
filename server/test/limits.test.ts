import assert from "node:assert/strict";
import { test } from "node:test";
import { readLimits } from "../src/jobs/limits.ts";

test("podrazumevano popunjava jezgra sa po 8 niti", () => {
  assert.deepEqual(readLimits({}, 64), { concurrency: 8, threadsPerJob: 8 });
  assert.deepEqual(readLimits({ ENLARGE_CONCURRENCY: "" }, 4), {
    concurrency: 1,
    threadsPerJob: 4,
  });
});

test("iz jedne zadate vrednosti računa drugu", () => {
  const threads = (value: string) => readLimits({ ENLARGE_CONCURRENCY: value }, 64).threadsPerJob;
  assert.equal(threads("16"), 4);
  assert.equal(threads("1"), 16);
  assert.equal(readLimits({ ENLARGE_THREADS_PER_JOB: "4" }, 64).concurrency, 16);
  assert.deepEqual(readLimits({ ENLARGE_CONCURRENCY: "3", ENLARGE_THREADS_PER_JOB: "5" }, 2), {
    concurrency: 3,
    threadsPerJob: 5,
  });
});

test("odbija vrednost koja nije ceo pozitivan broj", () => {
  for (const value of ["0", "-1", "2.5", "sve"]) {
    assert.throws(() => readLimits({ ENLARGE_CONCURRENCY: value }, 64), /ENLARGE_CONCURRENCY/);
  }
});
