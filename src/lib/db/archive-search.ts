/** Private reader text is never consulted by public searches. Trigram needs at least three codepoints. */
export function archiveMatch(alias: "rl" | "c", keyword: string) {
  if ([...keyword].length < 3 || keyword.includes("\0"))
    return {
      sql: `EXISTS(SELECT 1 FROM article_reference_archives a WHERE (a.canonical_url=${alias}.canonical_url OR a.url=${alias}.url) AND instr(lower(a.reader_text),lower(?))>0)`,
      params: [keyword],
    };
  const phrase = '"' + keyword.replaceAll('"', '""') + '"';
  return {
    sql: `${alias}.id IN (
      SELECT r.id FROM archive_search f JOIN article_reference_archives a ON a.rowid=f.rowid
      JOIN reference_library r ON (r.canonical_url=a.canonical_url OR r.url=a.url) WHERE archive_search MATCH ?
    )`,
    params: [phrase],
  };
}
