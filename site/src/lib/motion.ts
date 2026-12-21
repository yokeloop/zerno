// Moves are short and quiet (180–260 ms, one ease-out); with «reduce motion» they are off.
export const motion = (ms: number): number => (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms);
