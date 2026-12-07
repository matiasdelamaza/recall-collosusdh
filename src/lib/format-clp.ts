/**
 * Formato de montos en pesos chilenos (enteros, sin decimales): 12345 → "$12.345"; -12345 → "-$12.345".
 * Función pura: se usa en correos, en el portal del cliente y en el panel.
 */
const NUMBER = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0, useGrouping: true });

export function formatClp(n: number): string {
  const value = Math.round(Number.isFinite(n) ? n : 0);
  const abs = NUMBER.format(Math.abs(value));
  return value < 0 ? `-$${abs}` : `$${abs}`;
}
