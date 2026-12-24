import test from "node:test";
import assert from "node:assert/strict";
import { createSlidingWindowLimiter } from "../src/lib/rate-limit.ts";

test("rejects requests over the limit", () => {
  const limiter = createSlidingWindowLimiter({ windowMs: 1_000, maxRequests: 3 });
  assert.equal(limiter("k"), true);
  assert.equal(limiter("k"), true);
  assert.equal(limiter("k"), true);
  assert.equal(limiter("k"), false);
});

test("window slides: expired requests free the slot", async () => {
  const limiter = createSlidingWindowLimiter({ windowMs: 60, maxRequests: 1 });
  assert.equal(limiter("k"), true);
  assert.equal(limiter("k"), false);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(limiter("k"), true);
});

test("keys are isolated from each other", () => {
  const limiter = createSlidingWindowLimiter({ windowMs: 1_000, maxRequests: 1 });
  assert.equal(limiter("a"), true);
  assert.equal(limiter("b"), true);
  assert.equal(limiter("a"), false);
});

test("empty windowMs falls back to a no-op window", () => {
  const limiter = createSlidingWindowLimiter({ windowMs: 0, maxRequests: 1 });
  // 窗口为 0 时 cutoff == now，历史请求会立刻过期，因此几乎总是放行。
  assert.equal(limiter("k"), true);
  assert.equal(limiter("k"), true);
});

test("one idle sweep expires old keys, preserves active windows and stops when empty", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100 });
  const set = t.mock.method(globalThis, "setInterval");
  const clear = t.mock.method(globalThis, "clearInterval");
  const limiter = createSlidingWindowLimiter({ windowMs: 100, maxRequests: 1 });
  for (let i = 0; i < 5_000; i++) assert.equal(limiter(String(i)), true);
  t.mock.timers.tick(50);
  assert.equal(limiter("active"), true);
  t.mock.timers.tick(50);
  assert.equal(limiter("active"), false);
  assert.equal(set.mock.callCount(), 1);
  assert.equal(clear.mock.callCount(), 0);
  t.mock.timers.tick(100);
  assert.equal(clear.mock.callCount(), 1);
  assert.equal(limiter("active"), true);
  assert.equal(set.mock.callCount(), 2);
  t.mock.timers.tick(100);
  assert.equal(clear.mock.callCount(), 2);
});

test("rejections do not extend the window, and capacity follows key recency", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100 });
  const limiter = createSlidingWindowLimiter({ windowMs: 100, maxRequests: 1, maxKeys: 2 });
  assert.equal(limiter("a"), true);
  assert.equal(limiter("b"), true);
  t.mock.timers.tick(99);
  assert.equal(limiter("a"), false);
  assert.equal(limiter("c"), true);
  assert.equal(limiter("a"), false);
  t.mock.timers.tick(1);
  assert.equal(limiter("a"), true);
  assert.equal(limiter("c"), false);
});
