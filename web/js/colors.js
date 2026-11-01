// Preserve the reference's backgrounds; move ink toward black or white only
// as far as needed for WCAG AA small-text contrast in sRGB.
export const REFERENCE_PAIRS = [
  ['#E8452F', '#2B35C9'], ['#A9A0F5', '#E8722F'],
  ['#6EE87A', '#7A1F14'], ['#4BA3F0', '#BFE6FF'],
  ['#2B35C9', '#E8C93A'], ['#1E4620', '#7DE88A'],
  ['#F07838', '#A9A0F5'], ['#8FD8FF', '#3A6FE0'],
  ['#F5D93A', '#C2381F'], ['#C94FA8', '#F5E86E'],
  ['#2FA88A', '#F2B5D4'], ['#5B45D9', '#79E8C4'],
];
const rgb = (hex) => hex.match(/[\da-f]{2}/gi).map((v) => parseInt(v, 16));
const hex = (channels) => '#' + channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
export function luminance(color) {
  const linear = rgb(color).map((v) => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
}
export function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
}
export function readableInk(background, foreground, minimum = 4.5) {
  if (contrast(background, foreground) >= minimum) return foreground;
  const start = rgb(foreground);
  const candidates = [0, 255].map((end) => {
    if (contrast(background, hex([end, end, end])) < minimum) return null;
    let low = 0, high = 1;
    const mix = (amount) => hex(start.map((v) => v + (end - v) * amount));
    for (let i = 0; i < 24; i += 1) {
      const mid = (low + high) / 2;
      if (contrast(background, mix(mid)) >= minimum) high = mid; else low = mid;
    }
    return { color: mix(high), distance: high };
  }).filter(Boolean).sort((a, b) => a.distance - b.distance);
  return candidates[0]?.color || (luminance(background) > .179 ? '#000000' : '#ffffff');
}
export const PALETTE = REFERENCE_PAIRS.map(([background, foreground]) => ({ background, foreground: readableInk(background, foreground) }));
