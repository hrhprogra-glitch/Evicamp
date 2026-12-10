/**
 * src/utils/cambiosDatos.ts (10/12/2026, pedido del dueño)
 * «Agrego algo en una PC y en la otra no lo veo hasta refrescar» → un solo vigilante para toda la app pregunta
 * cada 5 s (y al volver a la ventana) la versión de cada parte del sistema (fn_version_datos, solo lectura).
 * Cada sección se suscribe a sus partes con useCambiosEn(['salidas'], recargar) y recarga su lista SOLA y en
 * silencio cuando otra PC (o esta misma) cambia algo. Sin internet no hace nada (usa la última copia).
 */
import { useEffect, useRef } from 'react';
import { supabase } from '../db/supabase';

export type GrupoDatos = 'salidas' | 'inventario' | 'compras' | 'clientes' | 'agenda' | 'encargos' | 'taller' | 'pagos' | 'activos' | 'trabajadores';

const CADA_MS = 5000;
let ultima: Record<string, number> | null = null;
let temporizador: number | null = null;
let consultando = false;
const oyentes = new Set<(cambiados: Set<string>) => void>();

const revisar = async () => {
  if (consultando || oyentes.size === 0) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  consultando = true;
  try {
    const { data, error } = await (supabase as any).rpc('fn_version_datos', {}, { get: true });
    if (error || !data || typeof data !== 'object') return;
    const actual = data as Record<string, number>;
    if (ultima) {
      const cambiados = new Set(Object.keys(actual).filter((k) => Number(actual[k]) !== Number(ultima![k])));
      if (cambiados.size) oyentes.forEach((f) => { try { f(cambiados); } catch { /* una sección con error no frena a las demás */ } });
    }
    ultima = actual;
  } catch { /* sin conexión: se reintenta en la siguiente vuelta */ } finally {
    consultando = false;
  }
};

const alVolver = () => { if (document.visibilityState === 'visible') void revisar(); };

const arrancar = () => {
  if (temporizador !== null) return;
  temporizador = window.setInterval(() => void revisar(), CADA_MS);
  window.addEventListener('focus', alVolver);
  document.addEventListener('visibilitychange', alVolver);
  void revisar();
};
const detener = () => {
  if (temporizador === null || oyentes.size > 0) return;
  window.clearInterval(temporizador);
  temporizador = null;
  window.removeEventListener('focus', alVolver);
  document.removeEventListener('visibilitychange', alVolver);
};

/**
 * Recarga la sección cuando cambian sus partes. `recargar` debe ser silenciosa (sin pantalla de «cargando»).
 * `minimoMs`: tiempo mínimo entre dos recargas (las listas pesadas, como Inventario, usan más).
 */
export const useCambiosEn = (grupos: GrupoDatos[], recargar: () => void, minimoMs = 3000) => {
  const recargarRef = useRef(recargar);
  recargarRef.current = recargar;
  const clave = grupos.join(',');
  useEffect(() => {
    let ultimaVez = 0;
    let pendiente: number | null = null;
    const oyente = (cambiados: Set<string>) => {
      if (!clave.split(',').some((g) => cambiados.has(g))) return;
      const espera = Math.max(0, ultimaVez + minimoMs - Date.now());
      if (pendiente !== null) return;
      pendiente = window.setTimeout(() => {
        pendiente = null;
        ultimaVez = Date.now();
        recargarRef.current();
      }, espera);
    };
    oyentes.add(oyente);
    arrancar();
    return () => {
      oyentes.delete(oyente);
      if (pendiente !== null) window.clearTimeout(pendiente);
      detener();
    };
  }, [clave, minimoMs]);
};
