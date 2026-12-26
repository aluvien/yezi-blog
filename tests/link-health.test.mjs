import test from "node:test";
import assert from "node:assert/strict";
import { checkOriginalLink } from "../src/lib/admin/link-health.ts";

const start = "https://example.com/item";
test("link checks distinguish gone from temporarily blocked and cancel bodies", async () => {
  for (const [status, expected] of [
    [200, "可访问"],
    [403, "需核对"],
    [404, "原文失效"],
    [410, "原文失效"],
    [429, "需核对"],
    [502, "需核对"],
  ]) {
    let cancelled = false;
    const result = await checkOriginalLink(
      start,
      async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
            },
          }),
          { status },
        ),
    );
    assert.ok(result.startsWith(expected));
    assert.ok(cancelled);
  }
  assert.equal(await checkOriginalLink(start, async () => new Response(null, { status: 204 })), "可访问");
  assert.match(
    await checkOriginalLink(start, async () => {
      throw new Error("DNS");
    }),
    /需核对/,
  );
});
test("link checks resolve relative redirects, bound loops and refuse local targets", async () => {
  const calls = [];
  const result = await checkOriginalLink(start, async (url) => {
    calls.push(url);
    return new Response(null, { status: 302, headers: { location: "/next" } });
  });
  assert.equal(calls.length, 4);
  assert.equal(calls[1], "https://example.com/next");
  assert.match(result, /跳转过多/);
  assert.match(await checkOriginalLink("http://127.0.0.1/"), /需核对/);
});
