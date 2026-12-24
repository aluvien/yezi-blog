/** 只有仍使用圆体的页面需要这份字形索引。React 将其提升到 head 并在导航时去重。 */
export function ChironStyles() {
  // eslint-disable-next-line @next/next/no-css-tags
  return <link rel="stylesheet" href="/fonts/chiron/css/vf.css" precedence="default" />;
}
