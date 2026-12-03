export interface SparklinePaths {
  /** The stroke. */
  line: string;
  /** The same line closed down to the bottom edge, for the fill under it. */
  area: string;
}

/**
 * The SVG paths of a sparkline of `values` in a `width` × `height` box: the
 * first value at the left edge, the last at the right. The highest value and
 * a zero keep a small margin from the top and the bottom, so the stroke shows
 * whole.
 */
export function sparklinePaths(
  values: number[],
  width: number,
  height: number,
): SparklinePaths {
  if (values.length === 0) return { line: "", area: "" };
  const margin = 2;
  const max = Math.max(...values, 0);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const round = (value: number) => Math.round(value * 100) / 100;
  const points = values.map((value, index) => {
    const share = max === 0 ? 0 : value / max;
    const y = height - margin - share * (height - margin * 2);
    return `${round(index * step)},${round(y)}`;
  });
  // One value is a flat line across the whole box.
  if (points.length === 1) points.push(`${width},${points[0]!.split(",")[1]}`);
  const line = `M${points.join(" L")}`;
  return { line, area: `${line} L${width},${height} L0,${height} Z` };
}
