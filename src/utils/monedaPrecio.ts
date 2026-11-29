// src/utils/monedaPrecio.ts
// Monedas que el dueño puede elegir al escribir precios (Productos, Compras y Lotes).
// La app sigue trabajando y mostrando todo en soles: aquí solo convertimos lo que él escribe.

export type MonedaPrecio = 'PEN' | 'USD' | 'EUR' | 'JPY';

export const MONEDAS_PRECIO: { codigo: MonedaPrecio; simbolo: string; nombre: string }[] = [
  { codigo: 'PEN', simbolo: 'S/', nombre: 'Soles' },
  { codigo: 'USD', simbolo: 'US$', nombre: 'Dólares' },
  { codigo: 'EUR', simbolo: '€', nombre: 'Euros' },
  { codigo: 'JPY', simbolo: '¥', nombre: 'Yenes' },
];

export const simboloMonedaPrecio = (moneda: MonedaPrecio | string | undefined): string =>
  MONEDAS_PRECIO.find((m) => m.codigo === moneda)?.simbolo || 'S/';

export const nombreMonedaPrecio = (moneda: MonedaPrecio | string | undefined): string =>
  MONEDAS_PRECIO.find((m) => m.codigo === moneda)?.nombre || 'Soles';

export const esOtraMoneda = (moneda: MonedaPrecio | string | undefined): boolean =>
  Boolean(moneda) && moneda !== 'PEN';

// El tipo de cambio se escribe a mano (no hay internet). Para el yen se permite
// que sea pequeño (por ejemplo 0.027), por eso se aceptan muchos decimales.
export const tipoCambioValido = (moneda: MonedaPrecio, cambio: string | number | undefined): boolean => {
  if (!esOtraMoneda(moneda)) return true;
  const tasa = Number(cambio);
  return Number.isFinite(tasa) && tasa > 0;
};

// Devuelve el valor en soles que debe guardarse. Si la tasa no es válida
// devuelve 0 y quien llama debe avisar antes de guardar con tipoCambioValido.
export const precioEnSoles = (
  valor: string | number | undefined,
  moneda: MonedaPrecio | string | undefined,
  cambio: string | number | undefined,
  decimales = 2,
): number => {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero <= 0) return 0;
  const tasa = esOtraMoneda(moneda) ? Number(cambio) : 1;
  if (!Number.isFinite(tasa) || tasa <= 0) return 0;
  const factor = 10 ** decimales;
  return Math.round(numero * tasa * factor) / factor;
};

export const etiquetaTipoCambio = (moneda: MonedaPrecio): string =>
  `1 ${simboloMonedaPrecio(moneda)} = ¿cuántos soles?`;
