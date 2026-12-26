import test from "node:test";
import assert from "node:assert/strict";
import { CAPTURE_PATH, captureDestination, readCaptureFragment, validateCaptureLink } from "../src/lib/capture-link.ts";

test("the shared URL survives one decode and remains outside navigation requests", () => {
  const url = "https://example.org/中文?x=a+b&y=3%2F4#原文";
  const destination = new URL(captureDestination(url), "https://blog.example");
  assert.equal(destination.pathname, CAPTURE_PATH);
  assert.equal(destination.search, "");
  assert.equal(new Request(destination).url.split("#")[0], "https://blog.example/admin/capture");
  assert.equal(readCaptureFragment(destination.hash).url, url);
  assert.equal(readCaptureFragment("#other=example"), null);
  assert.equal(readCaptureFragment(""), null);
  assert.equal(readCaptureFragment("#url=%ZZ").ok, false);
  assert.equal(readCaptureFragment("#url=%E0%A4").ok, false);
  assert.equal(readCaptureFragment("#url=").ok, false);
});

test("manual and shared links reject unsafe schemes, credentials, malformed URLs and oversized input", () => {
  for (const input of [
    "javascript:alert(1)",
    "data:text/html,Hi",
    "file:///tmp/foo",
    "//test.example/x",
    "https://admin:password@example.org",
    "http://",
    "https://bad\n.example",
    "https://a.example/" + "x".repeat(2000),
  ]) {
    assert.equal(validateCaptureLink(input).ok, false, input);
    assert.equal(readCaptureFragment("#url=" + encodeURIComponent(input)).ok, false, input);
  }
  assert.equal(validateCaptureLink(" https://example.org/article ").url, "https://example.org/article");
});

test("GitHub routing is limited to repository URLs and strips private query data from registration", () => {
  const url = "https://github.com/Example/Repo.git/tree/main?token=secret";
  const result = readCaptureFragment("#url=" + encodeURIComponent(url));
  assert.equal(result.repository.repoUrl, "https://github.com/Example/Repo");
  assert.equal(result.repository.fullName, "example/repo");
  for (const input of [
    "https://github.com/Example",
    "https://github.com.example/Example/Repo",
    "https://example.org/Example/Repo",
  ]) {
    assert.equal(validateCaptureLink(input).repository, null);
  }
});
