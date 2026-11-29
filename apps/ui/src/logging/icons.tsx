/** The sparkles on the pill's Summary button. */

/** A four-pointed star centred at (x, y), `r` from its centre to each point. */
const star = (x: number, y: number, r: number) => {
  const a = r * 0.16;
  return `M${x} ${y - r}Q${x + a} ${y - a} ${x + r} ${y}Q${x + a} ${y + a} ${x} ${y + r}Q${x - a} ${y + a} ${x - r} ${y}Q${x - a} ${y - a} ${x} ${y - r}Z`;
};
const sparkles = [star(6.25, 9.25, 5.75), star(12.5, 3.25, 2.5), star(12.75, 12.75, 1.75)].join("");

/** The session's summary, on the pill's Summary button. */
export const SparklesIcon = ({ size = 16 }: { readonly size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <path d={sparkles} fill="currentColor" />
  </svg>
);
