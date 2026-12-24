import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { formatDate, formatDateOnly, formatRelativeTime } from "../src/lib/format.ts";

test("formats dates consistently across server and browser time zones", () => {
  const script = `
    import { formatDate, formatDateOnly } from './src/lib/format.ts';
    const inputs = ['2026-12-04T18:38:51.522Z', '2026-12-31T16:00:00Z',
      '2026-12-05T00:38:51', '2026-12-05', 'invalid'];
    console.log(JSON.stringify(inputs.map(value => [formatDateOnly(value), formatDate(value)])));
  `;
  const expected = [
    ["2026-12-05", "2026-12-05 02:38"],
    ["2027-01-01", "2027-01-01 00:00"],
    ["2026-12-05", "2026-12-05 00:38"],
    ["2026-12-05", "2026-12-05 08:00"],
    ["invalid", "invalid"],
  ];
  for (const tz of ["UTC", "Asia/Shanghai", "America/Los_Angeles"]) {
    const output = execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
      cwd: process.cwd(), env: { ...process.env, TZ: tz }, encoding: "utf8",
    });
    assert.deepEqual(JSON.parse(output), expected, tz);
  }
});

test("preserves invalid inputs and relative-time behavior", () => {
  assert.equal(formatDateOnly("not a date"), "not a date");
  assert.equal(formatDate("not a date"), "not a date");
  assert.equal(formatRelativeTime("not a date"), "not a date");
  const now = Date.now;
  try {
    Date.now = () => Date.parse("2026-12-12T18:38:51.522Z");
    assert.equal(formatRelativeTime("2026-12-12T18:37:51.522Z"), "1 分钟前");
    assert.equal(formatRelativeTime("2026-12-04T18:38:51.522Z"), "2026-12-05");
  } finally {
    Date.now = now;
  }
});
