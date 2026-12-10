/**
 * src/utils/medidaSalida.ts (10/12/2026)
 * Medida de una línea de salida comparada con la del producto. En ecosistema las salidas viejas (migradas)
 * guardaron la medida con distintos nombres ("Unidad", "UND", "UNID", "METRO", "METROS"…) y algunos
 * productos que hoy se cuentan en METROS o KILOS salieron por TUBO/ROLLO/SACO ("0.4" = 0.4 tubo de 5 m).
 * Regla del proyecto (24/11/2026): «3» nunca significa 3 M; se convierte con el factor de la presentación.
 * Esto solo CONVIERTE PARA MOSTRAR: no cambia nada guardado.
 */
import { UNIDADES, unidadDe } from './unidades';
import { presentacionesValidas } from './presentaciones';

const ALIAS: Record<string, string> = {
  UNIDAD: 'UND', UNIDADES: 'UND', UNID: 'UND', UN: 'UND', U: 'UND', PZA: 'PIEZA',
  METRO: 'M', METROS: 'M', MT: 'M', MTS: 'M', MTR: 'M',
  KILO: 'KG', KILOS: 'KG', KGS: 'KG', KILOGRAMO: 'KG', KILOGRAMOS: 'KG',
  LITRO: 'LT', LITROS: 'LT', LTS: 'LT',
};
const CORTOS = new Set(UNIDADES.map((u) => u.corto));

/** Nombre normal de una medida escrita de cualquier forma ("Unidad" → UND, "METROS" → M). Desconocida: tal cual. */
export const medidaNormal = (u: string | null | undefined): string => {
  const t = String(u || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!t) return '';
  return ALIAS[t] || t;
};

export type ProductoMedida = { unit?: string | null; control_type?: string | null; sunat_unit_code?: string | null; presentaciones?: unknown };

/**
 * Pasa una cantidad de una línea de salida a la medida del producto.
 * - Misma medida → igual.
 * - Línea "por unidad" de un producto por METRO/KILO → × factor de su presentación (TUBO x5, ROLLO x100, SACO x40).
 * - Línea en el nombre de una presentación (ej. "ROLLO") → × su factor.
 * - Si no hay cómo convertir, se deja la cantidad tal cual (convertida = false).
 */
export const aMedidaDelProducto = (cantidad: number, unidadLinea: string | null | undefined, producto: ProductoMedida | null | undefined) => {
  const base = producto ? unidadDe(producto).corto : medidaNormal(unidadLinea) || 'UND';
  const linea = medidaNormal(unidadLinea) || base;
  if (!producto || linea === base) return { cantidad, medida: base, convertida: false, factor: 1, medidaLinea: linea };
  const pres = presentacionesValidas(producto.presentaciones);
  const mismaPres = pres.find((p) => medidaNormal(p.unidad) === linea);
  const baseDecimal = unidadDe({ unit: base }).tipo === 'DECIMAL';
  const lineaEntera = CORTOS.has(linea) && unidadDe({ unit: linea }).tipo === 'ENTERA';
  const factor = mismaPres?.factor || (baseDecimal && lineaEntera ? pres[0]?.factor : 0) || 0;
  if (factor > 0) {
    const medidaLinea = mismaPres ? medidaNormal(mismaPres.unidad) : medidaNormal(pres[0]?.unidad) || linea;
    return { cantidad: cantidad * factor, medida: base, convertida: true, factor, medidaLinea };
  }
  return { cantidad, medida: base, convertida: false, factor: 1, medidaLinea: linea };
};

/** Número con hasta 2 decimales, sin ceros de sobra (95.3, 2, 0.75). */
export const cantidadCorta = (n: number) => Number(n || 0).toLocaleString('es-PE', { maximumFractionDigits: 2 });
