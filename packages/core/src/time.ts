/** 75.5 → "1:15.50". Languages differ in the decimal separator. */
export function formatTime(seconds: number, decimal = '.'): string {
  const hundredths = Math.round(Math.max(0, seconds) * 100);
  const rest = ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0').replace('.', decimal);
  return `${Math.floor(hundredths / 6000)}:${rest}`;
}

/** Accepts a dot or a comma in any language. Reads "75.5", "1:15,5" or "0:01:15". Returns nothing if this is not a time. */
export function parseTime(text: string): number | undefined {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length > 3 || !parts.every((part) => /^\d+(\.\d*)?$/.test(part))) return undefined;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}
