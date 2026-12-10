/**
 * src/utils/pagosEmpresa.ts (10/12/2026)
 * Finanzas › PAGOS: pagos que la empresa tiene que hacer (préstamos, luz, agua, Verisure…) y su comprobante.
 * Aquí: tipos, cálculo de «vencido / vence pronto» y un contador compartido para la campanita del menú.
 * Solo administradores (permiso gerencia_configuracion_sistema o acceso total).
 */
import { useSyncExternalStore } from 'react';

export type RepetirPago = 'NINGUNO' | 'MENSUAL' | 'BIMESTRAL' | 'TRIMESTRAL' | 'ANUAL';
export type ArchivoPago = { nombre: string; tipo: string; data: string };

export interface PagoEmpresa {
  id: number;
  concepto: string;
  tipo: string;
  proveedor: string | null;
  monto: number;
  fecha_vencimiento: string;
  repetir: RepetirPago;
  avisar_dias: number;
  estado: 'PENDIENTE' | 'PAGADO';
  fecha_pago: string | null;
  monto_pagado: number | null;
  metodo_pago: string | null;
  documento: string | null;
  archivos: ArchivoPago[];
  notas: string | null;
  creado_por: string | null;
  pagado_por: string | null;
  created_at: string;
}

export const TIPOS_PAGO: { id: string; nombre: string; icono: string }[] = [
  { id: 'PRESTAMO', nombre: 'Préstamo', icono: '🏦' },
  { id: 'LUZ', nombre: 'Luz', icono: '💡' },
  { id: 'AGUA', nombre: 'Agua', icono: '💧' },
  { id: 'INTERNET', nombre: 'Internet', icono: '🌐' },
  { id: 'TELEFONO', nombre: 'Teléfono / celular', icono: '📱' },
  { id: 'ALARMA', nombre: 'Alarma / seguridad (Verisure)', icono: '🚨' },
  { id: 'ALQUILER', nombre: 'Alquiler', icono: '🏠' },
  { id: 'IMPUESTO', nombre: 'Impuesto / SUNAT', icono: '🧾' },
  { id: 'PROVEEDOR', nombre: 'Proveedor / factura', icono: '📦' },
  { id: 'SUELDO', nombre: 'Sueldos', icono: '👷' },
  { id: 'OTRO', nombre: 'Otro', icono: '💰' },
];
export const tipoPago = (id: string) => TIPOS_PAGO.find((t) => t.id === id) || TIPOS_PAGO[TIPOS_PAGO.length - 1];

export const REPETIR: { id: RepetirPago; nombre: string }[] = [
  { id: 'NINGUNO', nombre: 'Una sola vez' },
  { id: 'MENSUAL', nombre: 'Cada mes' },
  { id: 'BIMESTRAL', nombre: 'Cada 2 meses' },
  { id: 'TRIMESTRAL', nombre: 'Cada 3 meses' },
  { id: 'ANUAL', nombre: 'Cada año' },
];

export const METODOS_PAGO = ['EFECTIVO', 'TRANSFERENCIA', 'YAPE', 'PLIN', 'TARJETA', 'DEBITO AUTOMATICO'];

/** Hoy en Perú como AAAA-MM-DD (sin depender de la hora UTC). */
export const hoyPeru = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

const diasEntre = (desde: string, hasta: string) =>
  Math.round((new Date(`${hasta}T12:00:00`).getTime() - new Date(`${desde}T12:00:00`).getTime()) / 86400000);

export type NivelAviso = 'VENCIDO' | 'HOY' | 'PRONTO' | 'AL_DIA' | 'PAGADO';
/** Cómo está un pago hoy: vencido, vence hoy, dentro de sus días de aviso o al día. */
export const avisoDePago = (p: Pick<PagoEmpresa, 'estado' | 'fecha_vencimiento' | 'avisar_dias'>, hoy = hoyPeru()) => {
  if (p.estado === 'PAGADO') return { nivel: 'PAGADO' as NivelAviso, dias: 0, texto: 'Pagado' };
  const dias = diasEntre(hoy, p.fecha_vencimiento);
  if (dias < 0) return { nivel: 'VENCIDO' as NivelAviso, dias, texto: `Vencido hace ${-dias} día${dias === -1 ? '' : 's'}` };
  if (dias === 0) return { nivel: 'HOY' as NivelAviso, dias, texto: 'Vence HOY' };
  if (dias <= (p.avisar_dias ?? 3)) return { nivel: 'PRONTO' as NivelAviso, dias, texto: `Vence en ${dias} día${dias === 1 ? '' : 's'}` };
  return { nivel: 'AL_DIA' as NivelAviso, dias, texto: `Faltan ${dias} días` };
};
export const necesitaAviso = (p: PagoEmpresa, hoy = hoyPeru()) => ['VENCIDO', 'HOY', 'PRONTO'].includes(avisoDePago(p, hoy).nivel);

export const fechaCorta = (v: string | null | undefined) => {
  if (!v) return '—';
  const [a, m, d] = String(v).slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}/${a}` : String(v);
};

// ---- Contador compartido (campanita del menú): lo actualiza la alarma, lo lee el menú ----
let pendientesAviso = 0;
const oyentes = new Set<() => void>();
export const fijarPagosConAviso = (n: number) => {
  if (n === pendientesAviso) return;
  pendientesAviso = n;
  oyentes.forEach((f) => f());
};
export const usePagosConAviso = () => useSyncExternalStore(
  (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
  () => pendientesAviso,
);

/** Lee un archivo (foto o PDF del recibo) como base64. Fotos grandes se achican a JPEG para no pesar de más. */
export const leerArchivoPago = (file: File): Promise<ArchivoPago> => new Promise((resolve, reject) => {
  if (file.size > 8 * 1024 * 1024) { reject(new Error('El archivo pesa más de 8 MB.')); return; }
  const lector = new FileReader();
  lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
  lector.onload = () => {
    const data = String(lector.result || '');
    if (!file.type.startsWith('image/') || file.size < 400 * 1024) { resolve({ nombre: file.name, tipo: file.type || 'application/octet-stream', data }); return; }
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(img.width * escala); lienzo.height = Math.round(img.height * escala);
      lienzo.getContext('2d')?.drawImage(img, 0, 0, lienzo.width, lienzo.height);
      resolve({ nombre: file.name.replace(/\.[^.]+$/, '') + '.jpg', tipo: 'image/jpeg', data: lienzo.toDataURL('image/jpeg', 0.72) });
    };
    img.onerror = () => resolve({ nombre: file.name, tipo: file.type, data });
    img.src = data;
  };
  lector.readAsDataURL(file);
});
