// Canvas can't inherit the menu's CSS family. Keep the same face and
// fallbacks for the cockpit, map and course markers.
export function flightFont(size, weight = 800) {
  return weight + ' ' + size + 'px "M PLUS 1","Hiragino Sans","Yu Gothic",sans-serif';
}

// M PLUS 1 has tabular digits. A d.d reading takes 72% of the width of
// dd.d, so the digits don't suddenly narrow when crossing 10 m or 10 m/s.
export function readingWidth(value, width) {
  return value.length === 3 ? width * .72 : width;
}
