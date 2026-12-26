import test from "node:test";
import assert from "node:assert/strict";
import { modelArticles, organizeWithModel, similarArticles } from "../src/lib/admin/organize-analysis.ts";
const selected = [
  { id: 1, title: "苹果系统设计", summary: "界面布局", note: "私密笔记", url: "private-url", reader_text: "全文" },
];
test("only titles and summaries reach configured model", async () => {
  let sent;
  const result = await organizeWithModel(selected, {
    key: "test-key",
    endpoint: "https://example.test/v1",
    fetcher: async (url, init) => {
      sent = JSON.parse(init.body);
      assert.equal(String(url), "https://example.test/v1/chat/completions");
      return Response.json({ choices: [{ message: { content: "主题和提纲" } }] });
    },
  });
  assert.equal(result.text, "主题和提纲");
  assert.deepEqual(JSON.parse(sent.messages[1].content), [{ title: "苹果系统设计", summary: "界面布局" }]);
  assert.doesNotMatch(JSON.stringify(sent), /私密笔记|private-url|全文/);
  assert.deepEqual(Object.keys(modelArticles(selected)[0]), ["title", "summary"]);
});
test("local suggestions and failure fallback remain available", async () => {
  const results = similarArticles(selected, [
    { id: 1, title: "苹果系统设计", summary: "" },
    { id: 2, title: "苹果系统布局", summary: "" },
    { id: 3, title: "银河", summary: "" },
  ]);
  assert.deepEqual(
    results.map((item) => item.id),
    [2],
  );
  assert.match((await organizeWithModel(selected)).error, /未配置/);
  assert.match(
    (
      await organizeWithModel(selected, {
        key: "x",
        fetcher: async () => {
          throw new Error("timeout");
        },
      })
    ).error,
    /超时/,
  );
});
