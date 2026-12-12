// src/sections/Inventario/components/PanelCompras.tsx
// Inventario > Compras: listas de lo que hay que pedir a cada proveedor.
//  - Nueva lista: proveedor + productos buscados (05/11/2026: se quitó "Sugerir pedido" a pedido del dueño).
//  - Enviar / Imprimir: vista previa de la hoja del pedido con WhatsApp, PDF, Descargar e Imprimir.
//  - Recibir pedido: se confirma lo que llegó y su costo, y se crean TODOS los lotes de una vez
//    (igual que "Ingresar lote": lote + movimiento COMPRA + stock del producto recalculado).
// Tablas compras / compras_detalle (servidor/sql/seguridad-sesion.sql). Permiso: almacen_ingresar_lotes.
//
// Teclado (patrón "selector" del sistema): cada elemento navegable lleva data-nav="fila,columna" y las
// flechas van al vecino más cercano en esa dirección (moverEnGrilla). En los campos de número ↑ ↓ ya no
// cambian el valor sin querer; Enter pasa al siguiente campo. Esc cierra las ventanas.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCambiosEn } from '../../../utils/cambiosDatos';
import { createPortal } from 'react-dom';
import { filaEnMedio } from '../../../utils/flechasEspaciales';
import { BOTONES_INVENTARIO } from '../tecladoInventario';
import { ShoppingCart, Plus, Truck, Send, PackageCheck, Trash2, X, Search, Loader2, Undo2, FileText, Share2, Download, Printer, ArrowLeft, Receipt, Sparkles, Paperclip, Eye, Upload } from 'lucide-react';
import { imprimirTicket80mm } from '../../../utils/impresion';
import { supabase } from '../../../db/supabase';
import { usePermiso, useEmpleado, avisarSinPermiso } from '../../../utils/permisos';
import { avisar, confirmar } from '../../../utils/dialogos';
import { buscarYOrdenar, coincideBusqueda } from '../../../utils/busqueda';
import { BotonEscanerCelular } from '../../../components/BotonEscanerCelular';
import { PaginacionSobrio } from '../../../components/PaginacionSobrio';
import { buscarProductoPorCodigo } from '../../../utils/decodificarBarras';
import SelectorMonedaPrecio from '../../../components/SelectorMonedaPrecio';
import { esOtraMoneda, precioEnSoles, simboloMonedaPrecio, tipoCambioValido, type MonedaPrecio } from '../../../utils/monedaPrecio';
import type { Product } from '../types';
import { esDecimal, unidadDe as unidadDeProducto } from '../../../utils/unidades';
import { presentacionesValidas, nombrePresentacion } from '../../../utils/presentaciones';
import logoSiumax from '../../../assets/logo.png'; // logo predeterminado (el mismo del menú) si el negocio no subió el suyo

interface Proveedor { id: string; razon_social: string; telefono?: string | null }
// cantidad y costo_unit SIEMPRE en unidades; presentacion/factor (fase 1.2b) solo dicen cómo se pidió (5 CAJA x12 = 60)
interface Item { product_id: string; product_name: string; cantidad: number; costo_unit: number; unidad?: string; presentacion?: string | null; factor?: number | null }
// "5 CAJA x12 (60 UND)" si se pidió por presentación; si no, "60 UND"
const cantidadPedida = (d: { presentacion?: string | null; presentacion_factor?: number | null }, cant: number, unidad: string) =>
  d.presentacion && Number(d.presentacion_factor) > 1
    ? `${Math.round((cant / Number(d.presentacion_factor)) * 100) / 100} ${d.presentacion} (${cant} ${unidad})`
    : `${cant} ${unidad}`;
// 29/11/2026: el dinero se muestra con 2 decimales. Si la línea se pidió por presentación
// (1 ROLLO x100 MT), el precio visible es el del rollo, no el del metro: 4.7116/M → S/ 471.16 por rollo.
const factorPresentacion = (d: { presentacion?: string | null; presentacion_factor?: number | null }) =>
  d.presentacion && Number(d.presentacion_factor) > 1 ? Number(d.presentacion_factor) : 1;
const precioMostrado = (d: { costo_unit: number; presentacion?: string | null; presentacion_factor?: number | null }) =>
  (Number(d.costo_unit) || 0) * factorPresentacion(d);
import { formatearMonto } from '../../../utils/formato';
interface Compra {
  id: number; provider_id: string | null; proveedor: string | null; estado: 'PENDIENTE' | 'RECIBIDO' | 'ANULADO';
  notas: string | null; documento: string | null; autor: string | null; recibido_por: string | null; recibido_por_id: string | null;
  created_at: string; recibido_at: string | null; compras_detalle: (Item & { id: number; cantidad_recibida: number | null; batch_id: number | null; presentacion_factor?: number | null })[];
  // Fase 4 (migración Eco): PDF y fotos de la compra. Los migrados tienen url (en nuestro VPS); los nuevos, datos (dentro de la base).
  archivos?: ArchivoCompra[] | null;
}
interface ArchivoCompra { tipo?: 'PDF' | 'FOTO'; nombre: string; url?: string; datos?: string }

type ArchivoVisto = { url: string; nombre: string; imagen: boolean; temporal: boolean };
type PreparadoArchivo = ArchivoVisto | { motivo: string };

const nombreDescarga = (nombre: string, imagen: boolean) =>
  /\.[a-z0-9]+$/i.test(nombre) ? nombre : `${nombre}${imagen ? '.jpg' : '.pdf'}`;

const esImagen = (mime: string, bytes: Uint8Array, nombre: string) => {
  if (/^image\//i.test(mime) || /\.(jpe?g|png|gif|webp)$/i.test(nombre)) return true;
  const empieza = (...firma: number[]) => firma.every((b, i) => bytes[i] === b);
  return empieza(0xff, 0xd8, 0xff) || empieza(0x89, 0x50, 0x4e, 0x47) || empieza(0x47, 0x49, 0x46, 0x38);
};

/** Guarda el archivo en la PC (Descargas, o la carpeta que elija la app de escritorio). */
const descargarArchivo = (archivo: ArchivoVisto) => {
  const a = document.createElement('a');
  a.href = archivo.url;
  a.download = nombreDescarga(archivo.nombre, archivo.imagen);
  document.body.appendChild(a); a.click(); a.remove();
};

/** Lee un PDF/foto elegido y lo deja listo para guardar DENTRO de la compra (sin internet). */
const leerArchivo = (archivo: File): Promise<ArchivoCompra | null> => new Promise((resolver) => {
  if (archivo.size > 4 * 1024 * 1024) {
    void avisar('El archivo es muy grande (máximo 4 MB).');
    resolver(null);
    return;
  }
  const lector = new FileReader();
  lector.onload = () => resolver({
    tipo: /^image\//i.test(archivo.type) ? 'FOTO' : 'PDF',
    nombre: archivo.name, datos: String(lector.result || ''),
  });
  lector.onerror = () => { void avisar('No se pudo leer el archivo.'); resolver(null); };
  lector.readAsDataURL(archivo);
});

/** Texto que dice si la factura ya quedó guardada o si es un archivo viejo de la migración. */
const estadoAdjuntos = (adjuntos: ArchivoCompra[]) => {
  if (!adjuntos.length) return 'Sin archivo importado.';
  const nombres = adjuntos.map((a) => a.nombre).join(', ');
  return adjuntos.some((a) => a.datos)
    ? `✅ Archivo importado: ${nombres}`
    : `Archivo antiguo (puede no estar disponible): ${nombres}`;
};

/**
 * Prepara un adjunto para verlo o descargarlo DENTRO del sistema.
 * Los nuevos vienen en base64 (base de datos); los migrados apuntan a nuestro VPS y se leen con fetch.
 * Antes se abría la URL directa y, como esos PDF viejos ya no están, salía la página del sistema en vez del archivo.
 * Ahora se comprueba el contenido y se avisa claro si no es un PDF/foto real.
 */
const prepararArchivo = async (a: ArchivoCompra): Promise<PreparadoArchivo> => {
  if (a.datos) {
    try {
      const [cabecera, base64 = ''] = a.datos.split(',');
      const mime = /:(.*?);/.exec(cabecera)?.[1] || 'application/octet-stream';
      const binario = atob(base64);
      const bytes = new Uint8Array(binario.length);
      for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
      return {
        url: URL.createObjectURL(new Blob([bytes], { type: mime })),
        nombre: a.nombre, imagen: esImagen(mime, bytes, a.nombre), temporal: true,
      };
    } catch {
      return { motivo: 'el archivo guardado está dañado' };
    }
  }
  if (!a.url) return { motivo: 'el adjunto no tiene archivo' };
  try {
    const respuesta = await fetch(a.url, { cache: 'no-store' });
    if (!respuesta.ok) return { motivo: `el servidor devolvió el error ${respuesta.status}` };
    const tipo = respuesta.headers.get('content-type') || '';
    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    const pdf = bytes.length > 5 && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
    const imagen = esImagen(tipo, bytes, a.nombre);
    if (!pdf && !imagen) return { motivo: 'el archivo ya no está en el servidor (salió la página del sistema)' };
    return {
      url: URL.createObjectURL(new Blob([bytes], { type: pdf ? 'application/pdf' : (tipo || 'image/jpeg') })),
      nombre: a.nombre, imagen, temporal: true,
    };
  } catch {
    return { motivo: 'no se pudo leer el archivo del servidor' };
  }
};

const soles = (n: number) => `S/ ${formatearMonto((Number(n) || 0))}`;
// 29/11/2026: el costo unitario se guarda con hasta 4 decimales (ej. S/ 4.7116 por metro).
// Mostrarlo solo con 2 (S/ 4.71) hacía que 100 x 4.71 diera 471.00 mientras el subtotal decía 471.16.
// Los subtotales y el total siguen calculándose con el número completo; aquí solo se muestra.
// El precio visible es dinero: siempre 2 decimales. La precisión de 4 decimales sigue en la base y en los cálculos.
const solesCosto = (n: number) => soles(n);
const fecha = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-');
// Fase 1.1: con decimales = cualquier unidad decimal (kilo, litro, metro…; src/utils/unidades.ts)
const esPeso = (p?: Pick<Product, 'unit' | 'control_type'>) => esDecimal(p);
// Unidad que se muestra junto a cada cantidad: la del producto (UND, BOLSA, KG, M…)
const unidadDe = (p?: Pick<Product, 'unit' | 'control_type'>) => (!p ? '' : unidadDeProducto(p).corto);
// Cantidad sugerida: llegar al doble del stock mínimo
const sugerida = (p: Product) => {
  const falta = Math.max(0, (Number(p.minStock) || 0) * 2 - (Number(p.quantity) || 0));
  return esPeso(p) ? Math.max(1, Math.round(falta * 100) / 100) : Math.max(1, Math.ceil(falta));
};
const totalDe = (items: Pick<Item, 'cantidad' | 'costo_unit'>[]) => items.reduce((t, i) => t + (Number(i.cantidad) || 0) * (Number(i.costo_unit) || 0), 0);

const claseInput = 'w-full border-2 border-[var(--color-border)] bg-[var(--color-bg)] p-2 text-xs font-black text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]';
const claseSelectorCompra = 'border-2 border-[var(--color-border)] bg-[var(--color-bg)] p-1 text-[10px] font-black text-[var(--color-ink)] uppercase outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)] disabled:opacity-50';
// 28/11/2026: la cantidad de "Pedir" comparte celda con el desplegable de presentación. Sin `min-w-0 flex-1`
// el select se comía el campo y no se podía ver ni escribir (por ejemplo, 12.5 metros).
const claseInputCantidad = 'min-w-0 flex-1 border-2 border-[var(--color-border)] bg-[var(--color-bg)] p-2 text-xs font-black text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]';
const claseCasilla = 'w-5 h-5 cursor-pointer accent-[var(--color-ink)] focus:outline-none focus:ring-4 focus:ring-[var(--color-accent)] focus:ring-offset-1';
const claseBoton ='px-3 py-2 border-2 border-[var(--color-ink)] text-[10px] sm:text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 focus:outline-none focus:ring-4 focus:ring-[var(--color-accent)] focus:ring-offset-1 cursor-pointer disabled:opacity-50';

// ======================================================= Navegación con flechas
const FILA_PIE = 1000; // los botones de abajo de cada ventana siempre son la última fila
// Primer lugar del selector en Compras: su buscador (13/11/2026; antes "Nueva lista" o el filtro marcado)
export const inicioCompras = () => document.getElementById('buscador-compras');

const enfocar = (el: HTMLElement | null | undefined) => {
  if (!el) return false;
  el.focus();
  if (el instanceof HTMLInputElement && ['text', 'number', 'search', 'tel'].includes(el.type)) el.select();
  return true;
};

/** Mueve el foco al vecino [data-nav] en la dirección de la flecha. Devuelve true si se movió. */
const moverEnGrilla = (e: React.KeyboardEvent, contenedor: HTMLElement | null) => {
  const t = e.target as HTMLElement;
  const pos = t.dataset?.nav;
  if (!pos || !contenedor || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return false;
  const tipo = t instanceof HTMLInputElement ? t.type : '';
  // En texto, ← → mueven el cursor salvo en el borde. En fechas ← → también mueven el selector (antes cambiaban
  // día/mes/año y el selector quedaba atrapado): la fecha se escribe con números o se elige en el calendario (Enter)
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && t instanceof HTMLInputElement) {
    // (las casillas de marcar no tienen cursor: ← → siempre mueven el selector)
    if (tipo !== 'number' && t.value && typeof t.selectionStart === 'number') {
      const enBorde = e.key === 'ArrowLeft' ? t.selectionStart === 0 && t.selectionEnd === 0 : t.selectionEnd === t.value.length;
      if (!enBorde) return false;
    }
  }
  const [fila, col] = pos.split(',').map(Number);
  const todos = Array.from(contenedor.querySelectorAll<HTMLElement>('[data-nav]'))
    .filter((el) => el.offsetParent !== null && !(el as HTMLButtonElement).disabled)
    .map((el) => { const [f, c] = el.dataset.nav!.split(',').map(Number); return { el, f, c }; });
  let destino: { el: HTMLElement } | undefined;
  if (e.key === 'ArrowRight') destino = todos.filter((x) => x.f === fila && x.c > col).sort((a, b) => a.c - b.c)[0];
  if (e.key === 'ArrowLeft') destino = todos.filter((x) => x.f === fila && x.c < col).sort((a, b) => b.c - a.c)[0];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const otras = todos.filter((x) => (e.key === 'ArrowDown' ? x.f > fila : x.f < fila));
    if (otras.length) {
      const filaDestino = e.key === 'ArrowDown' ? Math.min(...otras.map((x) => x.f)) : Math.max(...otras.map((x) => x.f));
      const enFila = otras.filter((x) => x.f === filaDestino);
      // Al bajar a los botones de abajo se llega al principal (Guardar / Ingresar), nunca a "Cancelar"
      destino = filaDestino === FILA_PIE
        ? enFila.sort((a, b) => b.c - a.c)[0]
        : enFila.sort((a, b) => Math.abs(a.c - col) - Math.abs(b.c - col) || a.c - b.c)[0];
    }
  }
  // number y select: ↑ ↓ siempre se interceptan (no cambian el valor sin querer)
  if (destino || tipo === 'number' || t.tagName === 'SELECT') e.preventDefault();
  return destino ? enfocar(destino.el) : false;
};

/** Enter en un campo: pasa al siguiente campo [data-nav] (en orden de lectura); al final, al botón principal. */
const siguienteCampo = (e: React.KeyboardEvent, contenedor: HTMLElement | null, principal: string) => {
  const t = e.target as HTMLElement;
  if (e.key !== 'Enter' || !(t instanceof HTMLInputElement) || !contenedor) return;
  e.preventDefault();
  // Las casillas de marcar y los campos apagados se saltan (Enter va al siguiente dato a escribir)
  const campos = Array.from(contenedor.querySelectorAll<HTMLElement>('input[data-nav]:not([type="checkbox"]), select[data-nav]'))
    .filter((el) => el.offsetParent !== null && !(el as HTMLInputElement).disabled);
  const i = campos.indexOf(t);
  if (!enfocar(campos[i + 1])) enfocar(document.getElementById(principal));
};

const abrirLista = (e: React.KeyboardEvent<HTMLSelectElement>) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    try { (e.currentTarget as HTMLSelectElement & { showPicker?: () => void }).showPicker?.(); } catch { /* sin showPicker */ }
  }
};

// Logo para la hoja y el PDF: el de Ajustes > Datos de la empresa o, si no hay, el de SiuMax.
// Se achica a 240 px para que el PDF no pese.
const logoParaPdf = (src: string) => new Promise<{ data: string; ancho: number; alto: number } | null>((resolve) => {
  const img = new Image();
  img.onload = () => {
    const escala = Math.min(1, 240 / Math.max(img.width, img.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.round(img.width * escala)); lienzo.height = Math.max(1, Math.round(img.height * escala));
    lienzo.getContext('2d')?.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    try { resolve({ data: lienzo.toDataURL('image/png'), ancho: lienzo.width, alto: lienzo.height }); } catch { resolve(null); }
  };
  img.onerror = () => resolve(null);
  img.src = src;
});

const logoTicketCache = new Map<string, string>();
const logoParaTicket = async (src: string): Promise<string> => {
  const key = src || 'logo-siumax';
  const cached = logoTicketCache.get(key);
  if (cached) return cached;
  const cargar = (url: string) => new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const max = 240;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * escala));
      c.height = Math.max(1, Math.round(img.height * escala));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      try { resolve(c.toDataURL('image/png')); } catch { resolve(url); }
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
  let data = await cargar(src);
  if (!data.startsWith('data:') && src !== logoSiumax) data = await cargar(logoSiumax);
  if (!data.startsWith('data:')) data = logoSiumax;
  logoTicketCache.set(key, data);
  return data;
};

// PDF de un pedido (jsPDF se carga solo al pedirlo, para no hacer más pesado el sistema)
// conPrecios = false (cajero con "Enviar / Imprimir pedidos" sin permiso de almacén): solo productos y cantidades
const pdfDeCompra = async (c: Compra, empresa: string, unidades: Map<string, string>, logo: string, conPrecios = true) => {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const recibida = c.estado === 'RECIBIDO';
  const num = String(c.id).slice(-6);
  let y = 18;
  // Logo arriba a la izquierda (16 mm de alto) y el nombre del negocio a su lado
  const imagen = await logoParaPdf(logo);
  let xNombre = 14;
  if (imagen) {
    const alto = 16, ancho = Math.min(40, (imagen.ancho / imagen.alto) * alto);
    doc.addImage(imagen.data, 'PNG', 14, 10, ancho, (imagen.alto / imagen.ancho) * ancho);
    xNombre = 14 + ancho + 4;
    y = 20;
  }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text(empresa || 'Pedido de compra', xNombre, y);
  doc.setFontSize(12);
  doc.text(`${recibida ? 'COMPRA RECIBIDA' : 'PEDIDO DE COMPRA'} #${num}`, 196, y, { align: 'right' });
  y += imagen ? 12 : 9;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  const datos = [
    `Proveedor: ${c.proveedor || 'Sin proveedor'}`,
    `Fecha: ${fecha(c.created_at)}${c.autor ? `   Armado por: ${c.autor}` : ''}`,
    ...(recibida ? [`Recibido: ${fecha(c.recibido_at)}${c.recibido_por ? ` por ${c.recibido_por}` : ''}${c.documento ? `   Factura: ${c.documento}` : ''}`] : []),
    `Estado: ${c.estado}`,
  ];
  datos.forEach((t) => { doc.text(t, 14, y); y += 6; });
  y += 3;
  // Tabla
  const col = { prod: 14, cant: conPrecios ? 128 : 194, costo: 156, sub: 196 };
  doc.setFillColor(30, 41, 59); doc.rect(14, y - 5, 182, 8, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold');
  doc.text('PRODUCTO', col.prod + 2, y); doc.text(recibida ? 'LLEGÓ' : 'CANT.', col.cant, y, { align: 'right' });
  if (conPrecios) { doc.text('COSTO U.', col.costo, y, { align: 'right' }); doc.text('SUBTOTAL', col.sub - 2, y, { align: 'right' }); }
  doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'normal');
  y += 8;
  let total = 0;
  for (const d of c.compras_detalle) {
    const cant = recibida ? Number(d.cantidad_recibida ?? 0) : Number(d.cantidad);
    const sub = cant * Number(d.costo_unit || 0);
    total += sub;
    const nombre = doc.splitTextToSize(d.product_name, 100);
    if (y + nombre.length * 5 > 280) { doc.addPage(); y = 18; }
    doc.text(nombre, col.prod + 2, y);
    doc.text(`${cant} ${unidades.get(String(d.product_id)) || ''}`.trim(), col.cant, y, { align: 'right' });
    if (conPrecios) {
      doc.text(solesCosto(precioMostrado(d)), col.costo, y, { align: 'right' });
      doc.text(soles(sub), col.sub - 2, y, { align: 'right' });
    }
    y += nombre.length * 5 + 2;
    doc.setDrawColor(226, 232, 240); doc.line(14, y - 4, 196, y - 4);
  }
  y += 4;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  if (conPrecios) doc.text(`Total aprox.: ${soles(total)}`, 194, y, { align: 'right' });
  if (c.notas) { y += 10; doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(doc.splitTextToSize(`Nota: ${c.notas}`, 180), 14, y); }
  doc.setFontSize(8); doc.setTextColor(120, 120, 120);
  doc.text(`Generado el ${new Date().toLocaleString('es-PE')} · SiuMax Nego`, 14, 290);
  const proveedor = (c.proveedor || 'proveedor').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  return new File([doc.output('blob')], `Pedido-${num}-${proveedor}.pdf`, { type: 'application/pdf' });
};

// Hoja del pedido en HTML: es la vista previa y lo que se imprime (A4). Mismo contenido que el PDF.
const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
const htmlDeCompra = (c: Compra, empresa: string, unidades: Map<string, string>, logo: string, conPrecios = true) => {
  const recibida = c.estado === 'RECIBIDO';
  const num = String(c.id).slice(-6);
  let total = 0;
  const filas = c.compras_detalle.map((d) => {
    const cant = recibida ? Number(d.cantidad_recibida ?? 0) : Number(d.cantidad);
    const sub = cant * Number(d.costo_unit || 0);
    total += sub;
    return `<tr><td>${esc(d.product_name)}</td><td class="n">${esc(cantidadPedida(d, cant, unidades.get(String(d.product_id)) || ''))}</td>`
      + (conPrecios ? `<td class="n">${solesCosto(precioMostrado(d))}</td><td class="n b">${soles(sub)}</td>` : '') + '</tr>';
  }).join('');
  const datos = [
    ['Proveedor', c.proveedor || 'Sin proveedor'],
    ['Fecha', fecha(c.created_at)],
    ...(c.autor ? [['Armado por', c.autor]] : []),
    ...(recibida ? [['Recibido', `${fecha(c.recibido_at)}${c.recibido_por ? ` por ${c.recibido_por}` : ''}`]] : []),
    ...(recibida && c.documento ? [['Factura / guía', c.documento]] : []),
    ['Estado', c.estado],
  ].map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>Pedido ${num}</title><style>
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #111; font: 13px/1.4 Arial, Helvetica, sans-serif; }
body { padding: 28px 32px; }
@media print { body { padding: 0; } }
.cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 3px solid #1e293b; padding-bottom: 10px; }
.cab .marca { display: flex; align-items: center; gap: 14px; }
.cab .marca img { max-height: 64px; max-width: 160px; object-fit: contain; }
.cab h1 { margin: 0; font-size: 20px; text-transform: uppercase; }
.cab .doc { text-align: right; } .cab .doc b { display: block; font-size: 15px; } .cab .doc span { font-size: 22px; font-weight: 900; }
.datos { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 14px 0; }
.datos div { display: flex; gap: 8px; } .datos span { color: #555; min-width: 92px; }
table { width: 100%; border-collapse: collapse; margin-top: 6px; }
th { background: #1e293b; color: #fff; text-align: left; padding: 7px 8px; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
td { padding: 7px 8px; border-bottom: 1px solid #ddd; vertical-align: top; }
.n { text-align: right; white-space: nowrap; } .b { font-weight: 700; }
tr { page-break-inside: avoid; }
.total { text-align: right; font-size: 16px; font-weight: 900; margin-top: 12px; }
.nota { margin-top: 16px; padding: 8px 10px; border: 1px solid #ccc; }
.pie { margin-top: 28px; color: #888; font-size: 10px; }
</style></head><body>
<div class="cab"><div class="marca"><img src="${esc(new URL(logo, location.href).href)}" alt="Logo"><h1>${esc(empresa || 'Pedido de compra')}</h1></div><div class="doc"><b>${recibida ? 'COMPRA RECIBIDA' : 'PEDIDO DE COMPRA'}</b><span>#${num}</span></div></div>
<div class="datos">${datos}</div>
<table><thead><tr><th>Producto</th><th class="n">${recibida ? 'Llegó' : 'Cantidad'}</th>${conPrecios ? '<th class="n">Costo u.</th><th class="n">Subtotal</th>' : ''}</tr></thead><tbody>${filas}</tbody></table>
${conPrecios ? `<div class="total">Total aprox.: ${soles(total)}</div>` : ''}
${c.notas ? `<div class="nota"><b>Nota:</b> ${esc(c.notas)}</div>` : ''}
<div class="pie">Generado el ${esc(new Date().toLocaleString('es-PE'))} · SiuMax Nego</div>
</body></html>`;
};

// El mismo pedido en ticket de 80 mm (como las boletas de venta): logo embebido, centrado, letra legible.
const ticketDeCompra = async (c: Compra, empresa: string, unidades: Map<string, string>, logo: string, conPrecios = true) => {
  const recibida = c.estado === 'RECIBIDO';
  const num = String(c.id).slice(-6);
  const logoSrc = await logoParaTicket(String(logo || '') || logoSiumax);
  let total = 0;
  const items = c.compras_detalle.map((d) => {
    const cant = recibida ? Number(d.cantidad_recibida ?? 0) : Number(d.cantidad);
    const sub = cant * Number(d.costo_unit || 0);
    total += sub;
    return `<div class="item"><div class="nom">${esc(d.product_name)}</div>`
      + (conPrecios
        ? `<div class="fila"><span>${esc(cantidadPedida(d, cant, unidades.get(String(d.product_id)) || ''))} x ${solesCosto(precioMostrado(d))}</span><b>${soles(sub)}</b></div></div>`
        : `<div class="fila"><span>Cantidad</span><b>${esc(cantidadPedida(d, cant, unidades.get(String(d.product_id)) || ''))}</b></div></div>`);
  }).join('');
  const datos = [
    ['Proveedor', c.proveedor || 'Sin proveedor'],
    ['Fecha', fecha(c.created_at)],
    ...(c.autor ? [['Armado por', c.autor]] : []),
    ...(recibida ? [['Recibido', `${fecha(c.recibido_at)}${c.recibido_por ? ` por ${c.recibido_por}` : ''}`]] : []),
    ...(recibida && c.documento ? [['Factura', c.documento]] : []),
    ['Estado', c.estado],
  ].map(([k, v]) => `<div>${esc(k)}: <b>${esc(v)}</b></div>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>Pedido ${num}</title><style>
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; overflow-wrap: break-word; word-break: break-word; }
html, body { margin: 0; background: #fff; color: #000; font: 700 14px/1.4 'Courier New', Courier, monospace; }
body { width: 72mm; max-width: 100%; margin: 0 auto; padding: 3mm 3mm 4mm; }
.cab { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 6px; }
.cab img { display: block; margin: 0 auto 4px; max-height: 22mm; max-width: 50mm; object-fit: contain; }
.cab h1 { margin: 0; font-size: 17px; text-transform: uppercase; letter-spacing: .08em; }
.cab .tipo { margin-top: 6px; font-weight: 900; text-transform: uppercase; font-size: 13px; }
.cab .num { font-size: 18px; font-weight: 900; letter-spacing: .12em; }
.datos { text-transform: uppercase; font-size: 12px; border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 4px; }
.item { padding: 4px 0; border-bottom: 1px dotted #999; }
.item .nom { font-weight: 900; text-transform: uppercase; }
.fila { display: flex; justify-content: space-between; gap: 6px; font-size: 12px; }
.total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 900; border-top: 2px solid #000; margin-top: 6px; padding-top: 4px; }
.nota { margin-top: 8px; border: 1px solid #000; padding: 4px; font-size: 12px; }
.pie { margin-top: 10px; text-align: center; font-size: 12px; }
</style></head><body>
<div class="cab">${logoSrc ? `<img src="${logoSrc}" alt="">` : ''}<h1>${esc(empresa || 'Mi negocio')}</h1>
<div class="tipo">${recibida ? 'Compra recibida' : 'Pedido de compra'}</div><div class="num">#${num}</div></div>
<div class="datos">${datos}</div>
${items}
${conPrecios ? `<div class="total"><span>TOTAL APROX.</span><span>${soles(total)}</span></div>` : ''}
${c.notas ? `<div class="nota">NOTA: ${esc(c.notas)}</div>` : ''}
<div class="pie">${esc(new Date().toLocaleString('es-PE'))}<br>SiuMax Nego</div>
</body></html>`;
};

interface Props {
  productos: Product[];
  // Al recibir un pedido: stock nuevo de cada producto (para refrescar la pantalla sin recargar)
  onStockActualizado: (cambios: { id: string; quantity: number }[]) => void;
}

export const PanelCompras: React.FC<Props> = ({ productos, onStockActualizado }) => {
  const puede = usePermiso('almacen_ingresar_lotes');
  // 'Recibir pedidos' sin permiso de almacén (cajero): solo ve pedidos (sin costos), los recibe y devuelve lo que
  // él mismo recibió. No arma, edita, anula ni envía. El servidor aplica las mismas reglas (fn_recibir/devolver_compra).
  const recibePedidos = usePermiso('compras_recibir');
  // 'Enviar / Imprimir pedidos' (cajero): ve "Enviar / Imprimir" en el detalle; sin permiso de almacén, sin precios
  const enviaPedidos = usePermiso('compras_enviar');
  const soloRecibe = !puede && (recibePedidos || enviaPedidos); // vista solo Compras, sin costos
  const puedeEnviar = puede || enviaPedidos;
  const conPrecios = puede;
  const empleado = useEmpleado();
  const panel = useRef<HTMLDivElement>(null);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [cargando, setCargando] = useState(true);
  // "Todas" de entrada (pedido del dueño, 13/11/2026)
  const [filtro, setFiltro] = useState<'PENDIENTE' | 'RECIBIDO' | 'TODAS'>('TODAS');
  const [busqueda, setBusqueda] = useState('');
  // Paginación de la lista (franja siempre visible, como Inventario).
  const [pagCompras, setPagCompras] = useState(1);
  const [editando, setEditando] = useState<Compra | 'nueva' | null>(null);
  const [recibiendo, setRecibiendo] = useState<Compra | null>(null);
  const [viendo, setViendo] = useState<Compra | null>(null); // detalle abierto (Enter sobre una lista)
  const [empresa, setEmpresa] = useState({ nombre: '', telefono: '', logo: logoSiumax }); // WhatsApp y logo de Ajustes
  const [previa, setPrevia] = useState<Compra | null>(null);
  const [previaTicket, setPreviaTicket] = useState(''); // Enviar / Imprimir: vista previa de la hoja

  const cargar = async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    const [c, p, e] = await Promise.all([
      supabase.from('compras').select('*, compras_detalle(*)').order('created_at', { ascending: false }).limit(200),
      supabase.from('providers').select('id, razon_social, telefono').eq('estado', 'ACTIVO').order('razon_social'),
      supabase.from('empresa_config').select('nombre_empresa, telefono, logo_url').limit(1).maybeSingle(),
    ]);
    setEmpresa({ nombre: String(e.data?.nombre_empresa || ''), telefono: String(e.data?.telefono || ''), logo: String(e.data?.logo_url || '') || logoSiumax });
    if (c.error) void avisar(`No se pudieron cargar las compras: ${c.error.message}`);
    setCompras((c.data as Compra[]) || []);
    setProveedores((p.data as Proveedor[]) || []);
    setCargando(false);
  };
  useEffect(() => { void cargar(); }, []);
  // 10/12/2026: lo que otra PC cambia aparece solo, sin refrescar (utils/cambiosDatos.ts).
  useCambiosEn(['compras'], () => { void cargar(true); });

  // Un adjunto nuevo se guarda en la base y se ve enseguida en el detalle y en la lista
  const guardarAdjuntos = (id: number, lista: ArchivoCompra[]) => {
    setCompras((prev) => prev.map((x) => (x.id === id ? { ...x, archivos: lista } : x)));
    setViendo((prev) => (prev && prev.id === id ? { ...prev, archivos: lista } : prev));
  };

  // El selector no se pierde al volver de otra ventana (p. ej. WhatsApp) ni al hacer clic en un espacio vacío:
  // se vuelve a marcar el último elemento elegido de Compras (o "Nueva lista")
  const ultimo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const recordar = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t?.dataset?.nav && panel.current?.contains(t) && !t.closest('[role="dialog"]')) ultimo.current = t;
    };
    const recuperar = () => setTimeout(() => {
      const activo = document.activeElement;
      if (activo && activo !== document.body) return;                       // ya hay algo seleccionado
      if (document.querySelector('[role="dialog"], [data-dialogo-sistema]')) return;
      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') return;
      const destino = ultimo.current?.isConnected && ultimo.current.offsetParent !== null ? ultimo.current : inicioCompras();
      enfocar(destino);
    }, 80);
    document.addEventListener('focusin', recordar);
    window.addEventListener('focus', recuperar);
    document.addEventListener('click', recuperar);
    return () => {
      document.removeEventListener('focusin', recordar);
      window.removeEventListener('focus', recuperar);
      document.removeEventListener('click', recuperar);
    };
  }, []);

  // Al volver de la vista previa al detalle, el selector queda en "Enviar / Imprimir"
  const focoDetalle = useRef<string | undefined>(undefined);
  useEffect(() => { if (!viendo && !previa) focoDetalle.current = undefined; }, [viendo, previa]);

  // Buscador: número de pedido, proveedor, quién la hizo o recibió, factura, fecha o un producto de la lista
  const visibles = compras.filter((c) => (filtro === 'TODAS' || c.estado === filtro) && coincideBusqueda(
    [`#${String(c.id).slice(-6)}`, c.proveedor, c.autor, c.recibido_por, c.documento, c.notas, fecha(c.created_at), ...c.compras_detalle.map((d) => d.product_name)], busqueda));
  const COMPRAS_POR_PAGINA = 50;
  const totalPagCompras = Math.max(1, Math.ceil(visibles.length / COMPRAS_POR_PAGINA));
  const visiblesPaginados = visibles.slice((pagCompras - 1) * COMPRAS_POR_PAGINA, pagCompras * COMPRAS_POR_PAGINA);
  useEffect(() => { setPagCompras(1); }, [filtro, busqueda]);

  const stockBajo = productos.filter((p) => p.unit !== 'CONSUMO' && Number(p.quantity) <= Number(p.minStock));

  const unidadPorId = useMemo(() => new Map(productos.map((p) => [String(p.id), unidadDe(p)])), [productos]);
  const conPermiso = (accion: string, hacer: () => void) => (puede ? hacer() : avisarSinPermiso(accion));
  const conPermisoRecibir = (accion: string, hacer: () => void) => (puede || recibePedidos ? hacer() : avisarSinPermiso(accion));
  // Devolver: el admin / almacén cualquier pedido; con solo 'Recibir pedidos', únicamente lo que uno recibió
  const puedeDevolver = (c: Compra) => puede || (recibePedidos && !!empleado?.id && c.recibido_por_id === String(empleado.id));
  // Al cerrar una ventana el foco vuelve a la lista (o a "Nueva lista")
  const volverFoco = (compraId?: number) => setTimeout(() => {
    enfocar((compraId && document.querySelector<HTMLElement>(`[data-compra="${compraId}"]`)) || inicioCompras());
  }, 350); // después de que los avisos devuelvan su foco (navegacionSesion), para que no lo pisen

  useEffect(() => {
    if (!previa) { setPreviaTicket(''); return; }
    let vivo = true;
    void ticketDeCompra(previa, empresa.nombre, unidadPorId, empresa.logo, conPrecios)
      .then((h) => { if (vivo) setPreviaTicket(h); })
      .catch(() => { if (vivo) setPreviaTicket(''); });
    return () => { vivo = false; };
  }, [previa, empresa.nombre, empresa.logo, unidadPorId, conPrecios]);

  // Número de WhatsApp de Ajustes > Datos de la empresa (Teléfono). Solo se usa si es un CELULAR peruano válido
  // (9 dígitos que empiezan en 9, con o sin 51): un fijo u otro formato hacía que WhatsApp diera "número no válido".
  // Si no sirve, WhatsApp se abre para elegir el chat.
  const numeroWhatsApp = () => {
    const d = empresa.telefono.replace(/\D/g, '');
    if (/^9\d{8}$/.test(d)) return `51${d}`;
    if (/^519\d{8}$/.test(d)) return d;
    return '';
  };
  const abrirWhatsApp = (texto: string) => {
    const numero = numeroWhatsApp();
    window.open(`https://api.whatsapp.com/send?${numero ? `phone=${numero}&` : ''}text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  };

  const enviarWhatsApp = (c: Compra) => {
    const recibida = c.estado === 'RECIBIDO';
    const lineas = c.compras_detalle.map((d) => {
      const cant = recibida ? (d.cantidad_recibida ?? 0) : d.cantidad;
      return `- ${cantidadPedida(d, Number(cant), unidadPorId.get(String(d.product_id)) || '')} x ${d.product_name}${conPrecios ? ` (${solesCosto(precioMostrado(d))} c/u)` : ''}`;
    }).join('\n');
    const total = totalDe(c.compras_detalle.map((d) => ({ cantidad: recibida ? Number(d.cantidad_recibida ?? 0) : d.cantidad, costo_unit: d.costo_unit })));
    const texto = [
      `*${recibida ? 'Compra recibida' : 'Pedido de compra'} #${String(c.id).slice(-6)}*${empresa.nombre ? ` - ${empresa.nombre}` : ''}`,
      `Proveedor: ${c.proveedor || 'Sin proveedor'}`,
      `Fecha: ${fecha(c.created_at)}${recibida ? ` - recibido ${fecha(c.recibido_at)}${c.documento ? ` (${c.documento})` : ''}` : ''}`,
      '', lineas, ...(conPrecios ? ['', `Total aprox.: ${soles(total)}`] : []),
      ...(c.notas ? ['', `Nota: ${c.notas}`] : []),
    ].join('\n');
    abrirWhatsApp(texto);
  };

  // Guarda el PDF en la PC (en el navegador va a Descargas; en la app de escritorio pregunta dónde guardarlo)
  const guardarArchivo = (archivo: File) => {
    const url = URL.createObjectURL(archivo);
    const a = document.createElement('a');
    a.href = url; a.download = archivo.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const descargarPdf = async (c: Compra) => {
    try {
      const archivo = await pdfDeCompra(c, empresa.nombre, unidadPorId, empresa.logo, conPrecios);
      guardarArchivo(archivo);
      await avisar(`📄 PDF descargado: "${archivo.name}".\n\nLo encuentras en Descargas (o en la carpeta que elegiste).`);
    } catch (e: any) {
      void avisar(`No se pudo crear el PDF: ${e?.message || e}`);
    }
  };

  // PDF del pedido: se comparte (ventana de compartir de Windows → WhatsApp) o, si la PC no lo permite, se guarda
  // y se abre el chat para adjuntarlo con el clip.
  const enviarPdf = async (c: Compra) => {
    try {
      const archivo = await pdfDeCompra(c, empresa.nombre, unidadPorId, empresa.logo, conPrecios);
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare?.({ files: [archivo] })) {
        try { await navigator.share({ files: [archivo], title: archivo.name, text: `Pedido #${String(c.id).slice(-6)}` }); return; }
        catch (e: any) { if (e?.name === 'AbortError') return; /* sin compartir: se guarda */ }
      }
      guardarArchivo(archivo);
      await avisar(`📄 Se guardó "${archivo.name}" (normalmente en Descargas).\n\nSe abrirá WhatsApp: adjúntalo con el clip 📎 → Documento.`);
      abrirWhatsApp(`Le envío el ${c.estado === 'RECIBIDO' ? 'detalle de la compra' : 'pedido'} #${String(c.id).slice(-6)} en PDF.`);
    } catch (e: any) {
      void avisar(`No se pudo crear el PDF: ${e?.message || e}`);
    }
  };

  // 10/12/2026 (dueño): «en vez de anular, que sea eliminar». Borra el pedido por completo (sus líneas e
  // historial se van con él, ON DELETE CASCADE). Solo pedidos sin nada ingresado al inventario (o ya anulados):
  // si una parte ya se recibió, primero hay que «Devolver lo ingresado» para no dejar lotes sueltos.
  const eliminar = async (c: Compra) => {
    if (c.compras_detalle.some((d) => d.batch_id != null)) {
      void avisar('Este pedido ya tiene productos ingresados al inventario. Primero usa «Devolver lo ingresado» y luego podrás eliminarlo.');
      return false;
    }
    if (!await confirmar(`¿Eliminar el pedido #${String(c.id).slice(-6)}${c.proveedor ? ` de ${c.proveedor}` : ''}? Se borra por completo y no se puede recuperar. No cambia el inventario.`)) return false;
    const { error } = await supabase.from('compras').delete().eq('id', c.id);
    if (error) { void avisar(`No se pudo eliminar: ${error.message}`); return false; }
    await cargar();
    volverFoco();
    return true;
  };

  // "Devolver lo ingresado": lo hace el SERVIDOR (fn_devolver_compra, todo o nada): retira los lotes y la compra
  // vuelve a PENDIENTE (no se borra). Revisa que nada se haya vendido ni mermado y, con solo "Recibir pedidos",
  // que lo haya recibido el mismo empleado. Queda en el historial con su nombre.
  const devolver = async (c: Compra) => {
    if (!await confirmar(
      `↩️ DEVOLVER LO INGRESADO\n\nUsa esto si te equivocaste al recibir (cantidades o el pedido equivocado):\n\n`
      + `• Se retirarán del inventario los lotes que se crearon al recibir.\n`
      + `• El stock vuelve a como estaba antes de recibir.\n`
      + `• El pedido NO se borra: vuelve a PENDIENTES para recibirlo bien.\n`
      + `• Queda registrado que tú lo devolviste.\n\n¿Devolver?`,
    )) return false;
    const { data, error } = await supabase.rpc('fn_devolver_compra', { p_compra_id: c.id });
    if (error) { void avisar(`⚠️ No se pudo devolver.\n\n${error.message}`); return false; }
    const cambios = ((data as any)?.cambios || []) as { id: string; quantity: number }[];
    if (cambios.length) onStockActualizado(cambios);
    await cargar();
    await avisar(`✅ Pedido devuelto: ${(data as any)?.lotes ?? 0} lote(s) retirado(s). El pedido #${String(c.id).slice(-6)} volvió a PENDIENTES.`);
    setFiltro('PENDIENTE');
    volverFoco(c.id);
    return true;
  };

  // ↑ desde la primera fila vuelve a la pestaña "Compras"
  const teclasPanel = (e: React.KeyboardEvent) => {
    // Las teclas dentro de una ventana (detalle, vista previa, editor...) las maneja esa ventana
    if (editando || recibiendo || viendo || previa || (e.target as HTMLElement).closest('[role="dialog"]')) return;
    const fila = Number((e.target as HTMLElement).dataset?.nav?.split(',')[0]);
    if (e.key === 'ArrowUp' && fila === 0) {
      e.preventDefault();
      const pestana = document.getElementById('btn-tab-compras');
      enfocar(filaEnMedio(e.target as HTMLElement, pestana, BOTONES_INVENTARIO) || pestana);
      return;
    }
    moverEnGrilla(e, panel.current);
  };

  const filtros = [['PENDIENTE', 'Pendientes'], ['RECIBIDO', 'Recibidas'], ['TODAS', 'Todas']] as const;
  const nombreFiltro = filtros.find(([f]) => f === filtro)?.[1] || '';

  return (
    <div id="panel-compras" ref={panel} onKeyDown={teclasPanel} className="flex flex-col gap-4 font-mono">
      {/* Fila 0 (dueño, 13/11/2026): buscador, filtro (Pendientes · Recibidas · Todas; "Todas" de entrada) y "Nueva lista",
          en UNA fila. Antes: título "Listas de compras" con su explicación y los filtros como botones. El aviso de stock
          bajo que estaba en ese texto queda en el botón (al pasar el mouse) y en "Sugerir pedido" de la lista. */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <div className="buscador-sobrio flex-1 shrink-0">
          <div className="buscador-sobrio__icono"><Search size={18} /></div>
          <input
            id="buscador-compras"
            type="text"
            data-nav="0,0"
            autoComplete="off"
            spellCheck={false}
            data-lpignore="true"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && busqueda) { e.preventDefault(); e.stopPropagation(); setBusqueda(''); } }}
            placeholder="BUSCAR PEDIDO, PROVEEDOR, PRODUCTO O FACTURA..."
          />
          {busqueda && (
            <div className="buscador-sobrio__match">
              <span className="buscador-sobrio__conteo">{visibles.length} MATCH</span>
              <button id="btn-borrar-buscador-compras" type="button" data-nav="0,1" className="buscador-sobrio__borrar" title="Borrar búsqueda"
                onClick={() => { setBusqueda(''); document.getElementById('buscador-compras')?.focus(); }}>
                <X size={14} />
              </button>
            </div>
          )}
        </div>
        <select id="filtro-compras" data-nav="0,2" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} className="filtro-sobrio w-full md:w-auto">
          {filtros.map(([f, nombre]) => <option key={f} value={f}>{nombre.toUpperCase()}</option>)}
        </select>
        {!soloRecibe && (
          <button id="btn-nueva-compra" type="button" data-nav="0,3" onClick={() => conPermiso('armar listas de compras', () => setEditando('nueva'))}
            title={stockBajo.length > 0 ? `${stockBajo.length} producto(s) con stock bajo: "Sugerir pedido" los agrega a la lista` : 'Armar una lista de compras para un proveedor'}
            style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties}
            className="boton-cabecera px-4 py-3 font-black text-[10px] lg:text-xs uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer rounded-none whitespace-nowrap shrink-0">
            <Plus size={14} /> Nueva lista
          </button>
        )}
      </div>

      {/* Listas en tabla; Enter abre el detalle */}
      {cargando ? (
        <div className="p-6 text-center text-xs font-black uppercase text-[var(--color-muted)]"><Loader2 className="inline animate-spin" size={16} /> Cargando...</div>
      ) : (
        <div className="tabla-marco flex flex-col">
          <PaginacionSobrio
            pagina={pagCompras}
            totalPaginas={totalPagCompras}
            onCambiar={setPagCompras}
            prefijo="compras"
            posicion="top"
            selectorFilas="#tabla-compras [data-compra]"
            idBuscador="buscador-compras"
          />
          <div className="w-full overflow-x-auto custom-scrollbar">
            <div id="tabla-compras" className="min-w-[900px]">
              {visibles.length === 0 ? (
                <div className="vacio-sobrio">
                  <Search size={32} />
                  {busqueda ? `Ninguna lista coincide con "${busqueda}"${filtro !== 'TODAS' ? ` en ${nombreFiltro.toLowerCase()}` : ''}.`
                    : filtro === 'PENDIENTE' ? (soloRecibe ? 'No hay pedidos por recibir.' : 'No hay pedidos pendientes. Crea una lista con "Nueva lista".') : 'No hay listas aquí.'}
                </div>
              ) : (
                <>
                  <div className="tabla-cabecera grid grid-cols-12 gap-3 p-4">
              <div className="col-span-2">Fecha / Pedido</div>
              <div className="col-span-3">Proveedor</div>
              <div className="col-span-1 text-center">Productos</div>
              <div className="col-span-1 text-right">{soloRecibe ? '' : 'Total'}</div>
              <div className="col-span-3">Recibido por / Factura</div>
              <div className="col-span-1 text-center">Estado</div>
            </div>
            {visiblesPaginados.map((c, n) => {
              const recibida = c.estado === 'RECIBIDO';
              const colorEstado = c.estado === 'PENDIENTE' ? 'border-[var(--color-warning)] text-[var(--color-warning-dark)] bg-[var(--color-warning-bg)]'
                : recibida ? 'border-[var(--color-success)] text-[var(--color-success)] bg-[var(--color-accent-bg)]'
                : 'border-[var(--color-border)] text-[var(--color-muted)] bg-[var(--color-bg)]';
              const total = totalDe(c.compras_detalle.map((d) => ({ cantidad: recibida ? Number(d.cantidad_recibida ?? 0) : d.cantidad, costo_unit: d.costo_unit })));
              return (
                <div key={c.id} data-compra={c.id} role="button" tabIndex={0} data-nav={`${n + 1},0`}
                  aria-label={`Pedido ${String(c.id).slice(-6)} de ${c.proveedor || 'sin proveedor'}, ${c.estado}. Enter para ver el detalle`}
                  onClick={() => setViendo(c)}
                  onKeyDown={(e) => {
                    // En los extremos, las flechas llevan a la franja de paginación (no al buscador).
                    if (e.key === 'ArrowUp' && n === 0) {
                      e.preventDefault(); e.stopPropagation();
                      document.getElementById('btn-pag-compras-sig')?.focus();
                      return;
                    }
                    if (e.key === 'ArrowDown' && n === visiblesPaginados.length - 1) {
                      e.preventDefault(); e.stopPropagation();
                      document.getElementById('btn-pag-bottom-compras-ant')?.focus();
                      return;
                    }
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setViendo(c); }
                  }}
                  className="tabla-fila grid grid-cols-12 gap-3 items-center min-h-[79px] p-4 cursor-pointer hover:bg-[var(--color-bg)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--color-ink)] focus:bg-[var(--color-accent-bg)]">
                  <div className="col-span-2">
                    <p className="font-black text-[var(--color-ink)]">{fecha(c.created_at)}</p>
                    <p className="text-[11px] font-bold text-[var(--color-muted)] uppercase">#{String(c.id).slice(-6)}{c.autor ? ` · ${c.autor}` : ''}</p>
                  </div>
                  <div className="col-span-3 font-black uppercase text-[var(--color-ink)] truncate flex items-center gap-2"><Truck size={14} className="shrink-0" /> <span className="truncate">{c.proveedor || 'Sin proveedor'}</span></div>
                  {/* Los productos se ven en el detalle (Enter); aquí solo cuántos son */}
                  <div className="col-span-1 text-center font-black text-[var(--color-ink)]">{c.compras_detalle.length}</div>
                  <div className="col-span-1 text-right font-black text-[var(--color-ink)]">{soloRecibe ? '' : soles(total)}</div>
                  {/* Quién lo recibió: el empleado con la sesión abierta al recibir (admin o cajero) */}
                  <div className="col-span-3 text-xs font-bold text-[var(--color-muted)] uppercase">
                    {recibida ? <>
                      <span className="block font-black text-[var(--color-ink)]">{c.recibido_por || 'Sin registrar'}</span>
                      {fecha(c.recibido_at)}{c.documento ? ` · ${c.documento}` : ''}
                    </> : '—'}
                  </div>
                  <div className="col-span-1 text-center">
                    <span className={`inline-block px-2 py-0.5 border-2 text-[10px] font-black uppercase ${colorEstado}`}>{c.estado}</span>
                  </div>
                </div>
              );
            })}
                </>
              )}
            </div>
          </div>
          <PaginacionSobrio
            pagina={pagCompras}
            totalPaginas={totalPagCompras}
            onCambiar={setPagCompras}
            prefijo="compras"
            posicion="bottom"
            selectorFilas="#tabla-compras [data-compra]"
            idBuscador="buscador-compras"
          />
        </div>
      )}

      {viendo && (
        <DetalleCompra
          compra={viendo}
          unidades={unidadPorId}
          soloRecibe={soloRecibe}
          puedeEnviar={puedeEnviar}
          puedeRecibir={puede || recibePedidos}
          puedeDevolver={puedeDevolver(viendo)}
          foco={focoDetalle.current}
          onCerrar={() => { const id = viendo.id; setViendo(null); volverFoco(id); }}
          onCompartir={() => { const c = viendo; setViendo(null); setPrevia(c); }}
          onEditar={() => conPermiso('editar listas de compras', () => { const c = viendo; setViendo(null); setEditando(c); })}
          onEliminar={() => conPermiso('eliminar listas de compras', () => { const c = viendo; void eliminar(c).then((ok) => { if (ok) setViendo(null); }); })}
          onRecibir={() => conPermisoRecibir('recibir pedidos', () => { const c = viendo; setViendo(null); setRecibiendo(c); })}
          onDevolver={() => conPermisoRecibir('devolver compras', () => { const c = viendo; void devolver(c).then((ok) => { if (ok) setViendo(null); }); })}
          onAdjuntosCambio={(lista) => guardarAdjuntos(viendo.id, lista)}
        />
      )}

      {previa && (
        <VistaPrevia
          compra={previa}
          hoja={htmlDeCompra(previa, empresa.nombre, unidadPorId, empresa.logo, conPrecios)}
          ticket={previaTicket}
          onCerrar={() => { const c = previa; setPrevia(null); focoDetalle.current = 'btn-detalle-compartir'; setViendo(c); }}
          onWhatsApp={() => enviarWhatsApp(previa)}
          onEnviarPdf={() => enviarPdf(previa)}
          onDescargar={() => descargarPdf(previa)}
        />
      )}

      {editando && (
        <EditorCompra
          compra={editando === 'nueva' ? null : editando}
          productos={productos}
          proveedores={proveedores}
          autor={empleado?.nombre || ''}
          onCerrar={async (guardadoId) => {
            const anterior = editando === 'nueva' ? undefined : editando.id;
            setEditando(null);
            if (guardadoId) { setFiltro('PENDIENTE'); await cargar(); }
            volverFoco(guardadoId || anterior);
          }}
        />
      )}
      {recibiendo && (
        <RecibirCompra
          compra={recibiendo}
          productos={productos}
          soloRecibe={soloRecibe}
          onCerrar={async (cambios) => {
            const id = recibiendo.id;
            setRecibiendo(null);
            if (cambios) {
              onStockActualizado(cambios);
              // 29/11/2026: al guardar una compra nueva el filtro queda en PENDIENTES. Si la recibimos
              // y lo dejamos, desaparece de la lista y parece que no la ingresó (había que recargar).
              // "Todas" deja ver la compra recién recibida SIN ocultar las que siguen pendientes.
              setFiltro((f) => (f === 'PENDIENTE' ? 'TODAS' : f));
              await cargar();
            }
            volverFoco(id);
          }}
        />
      )}
    </div>
  );
};

// ======================================================= Ventana base (Esc cierra)
const Ventana: React.FC<{ titulo: string; onCerrar: () => void; children: React.ReactNode; pie: React.ReactNode; cuerpo: React.RefObject<HTMLDivElement | null>; ancho?: string }> = ({ titulo, onCerrar, children, pie, cuerpo, ancho = 'max-w-3xl' }) => {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-dialogo-sistema]')) return;
      // Esc en un buscador con texto: primero borra la búsqueda (lo maneja el buscador)
      const activo = document.activeElement as HTMLInputElement | null;
      if (activo?.dataset?.escLimpia) return; // el buscador cierra primero su desplegable / borra su texto
      e.preventDefault(); e.stopPropagation(); onCerrar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [onCerrar]);
  // Al salir a otra ventana (WhatsApp, otro programa) y volver, el selector regresa al último lugar de ESTA ventana
  useEffect(() => {
    let ultimo: HTMLElement | null = null;
    const recordar = (e: FocusEvent) => { if (cuerpo.current?.contains(e.target as Node)) ultimo = e.target as HTMLElement; };
    const recuperar = () => setTimeout(() => {
      const caja = cuerpo.current;
      if (!caja || caja.contains(document.activeElement) || document.querySelector('[data-dialogo-sistema]')) return;
      const ventanas = document.querySelectorAll('[role="dialog"]');
      if (ventanas[ventanas.length - 1] !== caja.closest('[role="dialog"]')) return; // solo la ventana de más arriba
      const sirve = (el: HTMLElement | null) => !!el && el.isConnected && el.offsetParent !== null && !(el as HTMLInputElement).disabled;
      (sirve(ultimo) ? ultimo : caja.querySelector<HTMLElement>('[data-nav]'))?.focus();
    }, 120);
    document.addEventListener('focusin', recordar);
    window.addEventListener('focus', recuperar);
    return () => { document.removeEventListener('focusin', recordar); window.removeEventListener('focus', recuperar); };
  }, [cuerpo]);
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-4 font-mono">
      <div ref={cuerpo} className={`ventana-sobria bg-white border-2 border-[var(--color-ink)] w-full ${ancho} max-h-[calc(var(--alto-pantalla,100vh)*0.94)] flex flex-col`}
        onKeyDown={(e) => moverEnGrilla(e, cuerpo.current)}>
        <div className="ventana-cabecera">
          <h3 className="ventana-cabecera__titulo"><ShoppingCart size={18} /> {titulo}</h3>
          <button type="button" data-nav="-1,0" onClick={onCerrar} aria-label="Cerrar (Esc)" title="Cerrar (Esc)" className="ventana-cerrar"><X size={18} /></button>
        </div>
        <div className="p-4 overflow-y-auto custom-scrollbar flex flex-col gap-3">{children}</div>
        <div className="p-3 border-t-2 border-[var(--color-ink)] bg-[var(--color-bg)] flex flex-wrap justify-end gap-2 shrink-0">{pie}</div>
      </div>
    </div>
  );
};

// Visor del PDF/foto DENTRO de Compras: no abre pestaña nueva y Esc cierra solo el visor, no la compra.
// data-dialogo-sistema hace que la ventana de atrás sepa que hay algo encima y no se cierre con Esc.
const VisorArchivo: React.FC<{ archivo: ArchivoVisto; onCerrar: () => void }> = ({ archivo, onCerrar }) => {
  useEffect(() => {
    const teclas = (e: KeyboardEvent) => {
      if (document.getElementById('dialogo-sistema-aceptar')) return; // hay un aviso encima
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ' || e.key === 'Tab') {
        e.preventDefault(); e.stopImmediatePropagation(); onCerrar();
      }
    };
    window.addEventListener('keydown', teclas, true);
    const t = setTimeout(() => document.getElementById('btn-visor-cerrar')?.focus(), 0);
    return () => { clearTimeout(t); window.removeEventListener('keydown', teclas, true); };
  }, [onCerrar]);
  return createPortal(
    <div data-dialogo-sistema role="dialog" aria-modal="true" aria-label={`Ver ${archivo.nombre}`}
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-3 font-mono">
      <div className="ventana-sobria flex max-h-[92vh] w-full max-w-5xl flex-col border-2 border-[var(--color-ink)] bg-white">
        <div className="ventana-cabecera">
          <h3 className="ventana-cabecera__titulo"><FileText size={18} /> {archivo.nombre}</h3>
          <button id="btn-visor-cerrar" type="button" onClick={onCerrar} aria-label="Cerrar vista (Esc)" title="Cerrar vista (Esc)"
            className="ventana-cerrar"><X size={18} /></button>
        </div>
        <div className="min-h-[50vh] flex-1 overflow-auto bg-[var(--color-bg)] p-2">
          {archivo.imagen
            ? <img src={archivo.url} alt={archivo.nombre} className="mx-auto max-h-[78vh] max-w-full object-contain" />
            : <iframe src={archivo.url} title={archivo.nombre} className="h-[78vh] w-full border-0 bg-white" />}
        </div>
        <div className="border-t-2 border-[var(--color-ink)] px-4 py-2 text-right">
          <button id="btn-visor-descargar" type="button" onClick={() => descargarArchivo(archivo)}
            className={`${claseBoton} bg-[var(--color-ink)] text-[var(--color-accent)]`}><Download size={14} /> Descargar</button>
        </div>
      </div>
    </div>, document.body);
};

// ======================================================= Detalle (Enter sobre una lista). Tamaño de letra normal: Ajustes > Apariencia lo agranda
// Con 'soloRecibe' (cajero con 'Recibir pedidos'): sin costos ni totales; solo Recibir y, si él lo recibió, Devolver.
// Abajo, el registro de modificaciones (compras_historial): quién creó, editó, recibió, devolvió o anuló, y cuándo.
const ACCIONES: Record<string, string> = { CREADA: 'Creó la lista', EDITADA: 'Editó la lista', ANULADA: 'Anuló el pedido', RECIBIDA: 'Recibió el pedido', DEVUELTA: 'Devolvió lo ingresado' };

const DetalleCompra: React.FC<{
  compra: Compra; unidades: Map<string, string>; soloRecibe: boolean; puedeEnviar: boolean; puedeRecibir: boolean; puedeDevolver: boolean; foco?: string;
  onCerrar: () => void; onCompartir: () => void; onEditar: () => void; onEliminar: () => void; onRecibir: () => void; onDevolver: () => void;
  onAdjuntosCambio?: (lista: ArchivoCompra[]) => void;
}> = ({ compra: c, unidades, soloRecibe, puedeEnviar, puedeRecibir, puedeDevolver, foco, onCerrar, onCompartir, onEditar, onEliminar, onRecibir, onDevolver, onAdjuntosCambio }) => {
  const cuerpo = useRef<HTMLDivElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [visor, setVisor] = useState<(ArchivoVisto & { id: string }) | null>(null);
  const temporales = useRef<string[]>([]);
  const adjuntos = Array.isArray(c.archivos) ? c.archivos : [];
  useEffect(() => () => { temporales.current.forEach((u) => URL.revokeObjectURL(u)); }, []);
  // Los enlaces viejos de Eco ya salen como botones, no como texto dentro de las notas
  const notasVisibles = (c.notas || '').split('\n').filter((l) => !/^\s*(PDF|Fotos)\s*:/i.test(l)).join('\n').trim();
  // Importar = guardar el archivo DENTRO de la compra. Si ya hay uno, se reemplaza (con confirmación),
  // para poder corregir un PDF equivocado sin dejar dos facturas.
  const importarArchivo = async (archivo?: File, reemplazar = false) => {
    if (!archivo || subiendo) return;
    setSubiendo(true);
    const nuevo = await leerArchivo(archivo);
    if (!nuevo) {
      setSubiendo(false);
      setTimeout(() => enfocar(document.getElementById('btn-detalle-adjuntar')), 40);
      return;
    }
    const lista = reemplazar ? [nuevo] : [...adjuntos, nuevo];
    const { error } = await supabase.from('compras').update({ archivos: lista }).eq('id', c.id);
    setSubiendo(false);
    if (error) { void avisar('No se pudo guardar el archivo: ' + error.message); return; }
    onAdjuntosCambio?.(lista);
    setTimeout(() => {
      enfocar(document.getElementById('btn-detalle-adjuntar'));
      void avisar(`Archivo ${reemplazar ? 'reemplazado' : 'guardado'}: "${archivo.name}". Ya puedes verlo o descargarlo.`);
    }, 40);
  };
  const pedirArchivo = async () => {
    if (adjuntos.length && !await confirmar('Ya hay un archivo guardado. ¿Importar otro y reemplazarlo? El anterior se quitará.')) return;
    archivoRef.current?.click();
  };

  const sinArchivo = (motivo: string, nombre: string, id: string) => {
    enfocar(document.getElementById(id));
    void avisar(`No se pudo abrir "${nombre}": ${motivo}.\n\nSi es la factura antigua, impórtala de nuevo con «Importar PDF o foto».`);
  };
  const verArchivo = async (a: ArchivoCompra, i: number) => {
    const id = `btn-detalle-archivo-${i}`;
    const preparado = await prepararArchivo(a);
    if ('motivo' in preparado) return sinArchivo(preparado.motivo, a.nombre, id);
    if (preparado.temporal) temporales.current.push(preparado.url);
    setVisor({ ...preparado, id });
  };
  const bajarArchivo = async (a: ArchivoCompra, i: number) => {
    const id = `btn-detalle-descargar-${i}`;
    const preparado = await prepararArchivo(a);
    if ('motivo' in preparado) return sinArchivo(preparado.motivo, a.nombre, id);
    descargarArchivo(preparado);
    void avisar(`📄 Descargado: "${nombreDescarga(preparado.nombre, preparado.imagen)}". Lo encuentras en Descargas.`);
    if (preparado.temporal) setTimeout(() => URL.revokeObjectURL(preparado.url), 60_000);
    setTimeout(() => enfocar(document.getElementById(id)), 40);
  };
  const cerrarVisor = useCallback(() => {
    const id = visor?.id;
    setVisor(null);
    setTimeout(() => enfocar(document.getElementById(id || 'btn-detalle-adjuntar')), 30);
  }, [visor]);

  const recibida = c.estado === 'RECIBIDO';
  const parcial = c.compras_detalle.some((d) => d.batch_id != null);
  const filas = c.compras_detalle.map((d) => ({ ...d, mostrar: recibida ? Number(d.cantidad_recibida ?? 0) : Number(d.cantidad) }));
  const total = totalDe(filas.map((f) => ({ cantidad: f.mostrar, costo_unit: f.costo_unit })));
  const [historial, setHistorial] = useState<{ id: number; accion: string; empleado: string | null; detalle: string | null; created_at: string }[]>([]);
  useEffect(() => {
    void supabase.from('compras_historial').select('id, accion, empleado, detalle, created_at').eq('compra_id', c.id).order('created_at')
      .then(({ data }) => setHistorial((data as any[]) || []));
  }, [c.id]);

  // Botones: el principal va al final (↓ llega a él y es el que queda marcado al abrir)
  // Enviar (WhatsApp / PDF), descargar e imprimir están juntos en la vista previa
  const compartir = { clave: 'compartir', contenido: <><Share2 size={16} /> Enviar / Imprimir</>, clase: 'bg-white text-[var(--color-ink)]', hacer: onCompartir };
  const recibirBoton = { clave: 'recibir', contenido: <><PackageCheck size={16} /> Recibir</>, clase: 'bg-[var(--color-ink)] text-[var(--color-accent)]', hacer: onRecibir };
  const compartirPrincipal = { ...compartir, clase: 'bg-[var(--color-ink)] text-[var(--color-accent)]' };
  // 10/12/2026: «Eliminar» reemplaza a «Anular» (pedidos pendientes) y también sirve para borrar los ya anulados.
  const eliminarBoton = { clave: 'eliminar', contenido: <><Trash2 size={16} /> Eliminar</>, clase: 'bg-white text-[var(--color-danger)] border-[var(--color-danger)]', hacer: onEliminar };
  // Cajero (soloRecibe): "Enviar / Imprimir" si tiene ese permiso, "Recibir" si tiene el suyo
  const botones = c.estado === 'PENDIENTE'
    ? (soloRecibe
      ? [...(puedeEnviar ? [puedeRecibir ? compartir : compartirPrincipal] : []), ...(puedeRecibir ? [recibirBoton] : [])]
      : [
        compartir,
        ...(!parcial ? [{ clave: 'editar', contenido: <>Editar</>, clase: 'bg-white text-[var(--color-ink)]', hacer: onEditar }] : []),
        ...(!parcial ? [eliminarBoton] : []),
        { clave: 'recibir', contenido: <><PackageCheck size={16} /> Recibir</>, clase: 'bg-[var(--color-ink)] text-[var(--color-accent)]', hacer: onRecibir },
      ])
    : recibida
      ? [
        ...(puedeDevolver ? [{ clave: 'devolver', contenido: <><Undo2 size={16} /> Devolver lo ingresado</>, clase: 'bg-white text-[var(--color-danger)] border-[var(--color-danger)]', hacer: onDevolver }] : []),
        ...(puedeEnviar ? [compartirPrincipal] : []),
      ]
      : [
        ...(!soloRecibe ? [eliminarBoton] : []),
        ...(puedeEnviar ? [compartirPrincipal] : []),
      ];

  // Al abrir, el foco va al botón principal; si no hay botones, a la X
  useEffect(() => {
    setTimeout(() => enfocar((foco && document.getElementById(foco)) || (botones.length ? document.getElementById(`btn-detalle-${botones[botones.length - 1].clave}`) : null)
      || cuerpo.current?.querySelector<HTMLElement>('[data-nav="-1,0"]')), 30);
  }, []);

  return (
    <>
    <Ventana cuerpo={cuerpo} ancho="max-w-5xl" titulo={`Pedido #${String(c.id).slice(-6)} · ${c.estado}`} onCerrar={onCerrar}
      pie={<>{botones.length === 0 && <span className="mr-auto self-center text-[10px] font-bold uppercase text-[var(--color-muted)]">Solo lectura · Esc para cerrar</span>}
        {botones.map((b, i) => (
          <button key={b.clave} id={`btn-detalle-${b.clave}`} type="button" data-nav={`${FILA_PIE},${i}`} onClick={b.hacer}
            className={`${claseBoton} ${b.clase}`}>{b.contenido}</button>
        ))}</>}>
      <div className="flex flex-col gap-1">
        <p className="text-sm sm:text-base font-black uppercase text-[var(--color-ink)] flex items-center gap-2"><Truck size={16} /> {c.proveedor || 'Sin proveedor'}</p>
        <p className="text-[10px] font-bold text-[var(--color-muted)] uppercase">
          {fecha(c.created_at)}{c.autor ? ` · armado por ${c.autor}` : ''}
          {recibida && ` · recibido ${fecha(c.recibido_at)}${c.recibido_por ? ` por ${c.recibido_por}` : ''}${c.documento ? ` · ${c.documento}` : ''}`}
        </p>
        {notasVisibles && <p className="text-xs font-bold text-[var(--color-ink)] mt-1">📝 {notasVisibles}</p>}
      </div>
      {/* Fase 4: PDF y fotos de la compra. Ver / Descargar / Importar quedan en UNA SOLA FILA (27/11/2026). */}
      {(adjuntos.length > 0 || !soloRecibe) && (
        <div className="border-y-2 border-[var(--color-border)] py-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)] mb-1 flex items-center gap-1"><Paperclip size={12} /> Archivos de la compra</p>
          <p id="estado-adjuntos" className={`mb-2 text-[11px] font-bold ${adjuntos.some((a) => a.datos) ? 'text-[var(--color-success)]' : 'text-[var(--color-muted)]'}`}>
            {estadoAdjuntos(adjuntos)}
          </p>
          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto custom-scrollbar pb-1">
            {adjuntos.map((a, i) => {
              const imagen = a.tipo === 'FOTO' || /\.(jpe?g|png|gif|webp)$/i.test(a.nombre);
              return (
                <React.Fragment key={i}>
                  <button id={`btn-detalle-archivo-${i}`} type="button" data-nav={`1,${2 * i}`}
                    onClick={() => void verArchivo(a, i)} title={`Ver ${a.nombre}`}
                    className={`${claseBoton} shrink-0 whitespace-nowrap bg-white text-[var(--color-ink)]`}>
                    {imagen ? <Eye size={14} /> : <FileText size={14} />} {imagen ? 'Ver foto' : 'Ver factura'}
                  </button>
                  <button id={`btn-detalle-descargar-${i}`} type="button" data-nav={`1,${2 * i + 1}`}
                    onClick={() => void bajarArchivo(a, i)} title={`Descargar ${a.nombre}`}
                    className={`${claseBoton} shrink-0 whitespace-nowrap bg-white text-[var(--color-ink)]`}>
                    <Download size={14} /> Descargar
                  </button>
                </React.Fragment>
              );
            })}
            {!soloRecibe && <>
              <input ref={archivoRef} type="file" accept=".pdf,image/*" className="hidden" aria-label="Elegir PDF o foto para importar"
                onChange={(e) => { void importarArchivo(e.target.files?.[0], adjuntos.length > 0); e.target.value = ''; }} />
              <button id="btn-detalle-adjuntar" type="button" data-nav={`1,${2 * adjuntos.length}`} disabled={subiendo}
                title={adjuntos.length ? 'Reemplazar el archivo guardado' : 'Importar PDF o foto'}
                onClick={() => void pedirArchivo()} className={`${claseBoton} shrink-0 whitespace-nowrap bg-white text-[var(--color-ink)]`}>
                {subiendo ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {adjuntos.length ? 'Importar de nuevo' : 'Importar PDF o foto'}
              </button>
            </>}
          </div>
        </div>
      )}
      <table className="w-full text-xs">
        <thead><tr className="text-left text-[10px] uppercase tracking-widest text-[var(--color-muted)] border-b-2 border-[var(--color-ink)]">
          <th className="py-2 pr-2">Producto</th><th className="py-2 px-2 text-right">{recibida ? 'Llegó' : 'Pedir'}</th>
          {!soloRecibe && <><th className="py-2 px-2 text-right">Costo u.</th><th className="py-2 pl-2 text-right">Subtotal</th></>}
        </tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id} className="border-b border-[var(--color-border)]">
              <td className="py-2 pr-2 font-black text-[var(--color-ink)]">{f.product_name}
                {recibida && Number(f.cantidad_recibida ?? 0) !== Number(f.cantidad) && <span className="block text-[10px] font-bold text-[var(--color-warning-dark)]">pedido: {f.cantidad} {unidades.get(String(f.product_id))}</span>}
              </td>
              <td className="py-2 px-2 text-right font-black whitespace-nowrap">{f.mostrar} <span className="text-[10px] text-[var(--color-muted)]">{unidades.get(String(f.product_id))}</span>
                {f.presentacion && <span data-presentacion-pedido className="block text-[10px] font-bold text-[var(--color-info)]">{cantidadPedida(f, f.mostrar, unidades.get(String(f.product_id)) || '')}</span>}</td>
              {!soloRecibe && <>
                <td className="py-2 px-2 text-right font-bold text-[var(--color-muted)]">{solesCosto(precioMostrado(f))}</td>
                <td className="py-2 pl-2 text-right font-black">{soles(f.mostrar * Number(f.costo_unit))}</td>
              </>}
            </tr>
          ))}
        </tbody>
      </table>
      {!soloRecibe && <p className="text-right text-sm font-black text-[var(--color-ink)]">Total aprox. {soles(total)}</p>}
      {/* Registro de modificaciones */}
      <div className="border-t-2 border-[var(--color-ink)] pt-2">
        <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)] mb-1">Registro de cambios</p>
        {historial.length === 0 ? (
          <p className="text-[11px] font-bold text-[var(--color-muted)]">Sin cambios registrados.</p>
        ) : (
          <ul className="space-y-0.5">
            {historial.map((h) => (
              <li key={h.id} className="text-[11px] font-bold text-[var(--color-ink)]">
                <span className="text-[var(--color-muted)]">{new Date(h.created_at).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                {' · '}<b>{h.empleado || 'Sistema'}</b> — {ACCIONES[h.accion] || h.accion}{h.detalle ? ` (${h.detalle})` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Ventana>
    {visor && <VisorArchivo archivo={visor} onCerrar={cerrarVisor} />}
    </>
  );
};

// ======================================================= Enviar / Imprimir: vista previa de la hoja del pedido
// La hoja se ve tal cual se imprime. Botones agrupados: Enviar (WhatsApp texto / PDF), Guardar (Descargar PDF) e Imprimir.
// "Imprimir en": Hoja A4 (ventana de impresión: elegir impresora, copias, guardar como PDF) o Ticket de 80 mm
// (en la app de escritorio va directo a la ticketera, igual que las boletas). La vista previa cambia con la opción.
type Formato = 'HOJA' | 'TICKET';
const CLAVE_FORMATO = 'compras_formato_impresion';
const VistaPrevia: React.FC<{
  compra: Compra; hoja: string; ticket: string; onCerrar: () => void; onWhatsApp: () => void; onEnviarPdf: () => Promise<void>; onDescargar: () => Promise<void>;
}> = ({ compra: c, hoja, ticket, onCerrar, onWhatsApp, onEnviarPdf, onDescargar }) => {
  const cuerpo = useRef<HTMLDivElement>(null);
  const marco = useRef<HTMLIFrameElement>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  // Se recuerda la última opción elegida en esta PC
  const [formato, setFormato] = useState<Formato>(() => {
    try { return localStorage.getItem(CLAVE_FORMATO) === 'TICKET' ? 'TICKET' : 'HOJA'; } catch { return 'HOJA'; }
  });
  const elegirFormato = (f: Formato) => {
    setFormato(f);
    try { localStorage.setItem(CLAVE_FORMATO, f); } catch { /* sin almacenamiento: solo por esta vez */ }
  };
  const html = formato === 'TICKET' ? ticket : hoja;
  // Al volver de la ventana de impresión o de WhatsApp, el selector regresa al último botón usado
  const ultimo = useRef('btn-previa-imprimir');
  useEffect(() => {
    const recuperar = () => setTimeout(() => {
      const a = document.activeElement;
      if ((!a || a === document.body || a.tagName === 'IFRAME') && !document.querySelector('[data-dialogo-sistema]')) enfocar(document.getElementById(ultimo.current));
    }, 80);
    window.addEventListener('focus', recuperar);
    return () => window.removeEventListener('focus', recuperar);
  }, []);
  const hacer = async (id: string, accion: () => void | Promise<void>) => {
    if (ocupado) return;
    ultimo.current = id;
    setOcupado(id);
    try { await accion(); } finally {
      setOcupado(null);
      setTimeout(() => enfocar(document.getElementById(id)), 60); // el selector vuelve al botón usado
    }
  };
  const imprimir = async () => {
    if (formato === 'TICKET') {
      const r = await imprimirTicket80mm(ticket, `Pedido ${String(c.id).slice(-6)}`);
      if (!r.ok) await avisar(`No se pudo imprimir el ticket: ${r.motivo}\n\nRevisa que la ticketera esté encendida y elegida en el menú de la app (tecla Alt > Impresora de tickets).`);
      return;
    }
    marco.current?.contentWindow?.print();
  };
  // La hoja toma el alto de su contenido: se desplaza con la rueda dentro de la ventana
  const ajustarAlto = () => {
    const d = marco.current?.contentDocument;
    if (marco.current && d) marco.current.style.height = `${Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight || 0) + 2}px`;
  };
  // En pantalla la hoja no muestra barras de desplazamiento (el marco ya toma su alto completo); al imprimir no cambia nada
  const vista = html.replace('</head>', '<style>@media screen { html, body { overflow: hidden !important; } }</style></head>');
  useEffect(() => { setTimeout(() => enfocar(document.getElementById('btn-previa-imprimir')), 30); }, []);

  const botones: { grupo: string; id: string; contenido: React.ReactNode; clase: string; accion: () => void | Promise<void> }[] = [
    { grupo: 'Enviar', id: 'btn-previa-whatsapp', contenido: <><Send size={16} /> WhatsApp</>, clase: 'bg-white text-[var(--color-success)] border-[var(--color-success)]', accion: onWhatsApp },
    { grupo: 'Enviar', id: 'btn-previa-pdf', contenido: <><FileText size={16} /> PDF por WhatsApp</>, clase: 'bg-white text-[var(--color-success)] border-[var(--color-success)]', accion: onEnviarPdf },
    { grupo: 'Guardar', id: 'btn-previa-descargar', contenido: <><Download size={16} /> Descargar PDF</>, clase: 'bg-white text-[var(--color-ink)]', accion: onDescargar },
    { grupo: 'Imprimir', id: 'btn-previa-imprimir', contenido: <><Printer size={16} /> Imprimir</>, clase: 'bg-[var(--color-ink)] text-[var(--color-accent)]', accion: imprimir },
  ];
  const grupos = [...new Set(botones.map((b) => b.grupo))];

  return (
    <Ventana cuerpo={cuerpo} ancho="max-w-4xl" titulo={`Enviar, descargar o imprimir · Pedido #${String(c.id).slice(-6)}`} onCerrar={onCerrar}
      pie={<div className="w-full flex flex-wrap items-end justify-end gap-x-5 gap-y-2">
        <button id="btn-previa-volver" type="button" data-nav={`${FILA_PIE},-1`} onClick={onCerrar} title="Volver al detalle (Esc)"
          className={`${claseBoton} bg-white text-[var(--color-ink)] mr-auto self-end`}><ArrowLeft size={16} /> Volver</button>
        {grupos.map((g) => (
          <div key={g} className="flex flex-col gap-1">
            <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">{g}</span>
            <div className="flex flex-wrap gap-2">
              {botones.filter((b) => b.grupo === g).map((b) => (
                <button key={b.id} id={b.id} type="button" data-nav={`${FILA_PIE},${botones.indexOf(b)}`} aria-disabled={!!ocupado}
                  onClick={() => void hacer(b.id, b.accion)} className={`${claseBoton} ${b.clase}`}>
                  {ocupado === b.id ? <Loader2 size={16} className="animate-spin" /> : b.contenido}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">Imprimir en:</span>
          {([['HOJA', 'Hoja A4', FileText], ['TICKET', 'Ticket', Receipt]] as const).map(([f, nombre, Icono], i) => (
            <button key={f} id={`btn-formato-${f}`} type="button" data-nav={`0,${i}`} aria-pressed={formato === f} onClick={() => elegirFormato(f)}
              className={`${claseBoton} ${formato === f ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'bg-white text-[var(--color-ink)]'}`}>
              <Icono size={14} /> {nombre}
            </button>
          ))}
        </div>
        <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">
          Vista previa · {formato === 'TICKET' ? 'ticket de 80 mm' : 'hoja A4'}
        </p>
      </div>
      <div className="bg-[var(--color-bg)] border-2 border-[var(--color-border)] p-2 sm:p-4">
        {/* Sin foco ni clics dentro de la hoja: el selector siempre queda en los botones */}
        {/* Ticket: 80 mm por DENTRO (box-content: el borde punteado va por fuera, antes le quitaba ancho y salían barras) */}
        <iframe ref={marco} title="Vista previa del pedido" srcDoc={vista} tabIndex={-1} onLoad={ajustarAlto} scrolling="no"
          className={`${formato === 'TICKET' ? 'box-content w-[80mm] mx-auto border-2 border-dashed border-gray-400' : 'w-full border border-[var(--color-border)]'} min-h-[300px] bg-white shadow-[4px_4px_0_0_var(--color-border)] pointer-events-none block overflow-hidden`} />
      </div>
    </Ventana>
  );
};

// ======================================================= Crear / editar una lista
const EditorCompra: React.FC<{
  compra: Compra | null; productos: Product[]; proveedores: Proveedor[]; autor: string; onCerrar: (guardadoId: number | null) => void;
}> = ({ compra, productos, proveedores, autor, onCerrar }) => {
  const cuerpo = useRef<HTMLDivElement>(null);
  const [proveedorId, setProveedorId] = useState(compra?.provider_id || '');
  const [listaProveedores, setListaProveedores] = useState(proveedores);
  useEffect(() => {
    void supabase.from('providers').select('id, razon_social, telefono').eq('estado', 'ACTIVO').order('razon_social')
      .then(({ data }) => { if (data) setListaProveedores(data as Proveedor[]); });
  }, []);
  const [notas, setNotas] = useState(compra?.notas || '');
  // El PDF/foto se elige AQUÍ, en "Nueva lista", y se guarda junto con la lista (27/11/2026).
  const [archivos, setArchivos] = useState<ArchivoCompra[]>(Array.isArray(compra?.archivos) ? compra.archivos! : []);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [importando, setImportando] = useState(false);
  const [items, setItems] = useState<Item[]>(compra?.compras_detalle.map((d) => ({
    product_id: String(d.product_id), product_name: d.product_name, cantidad: Number(d.cantidad), costo_unit: Math.round(Number(d.costo_unit) * 10000) / 10000,
    presentacion: d.presentacion ?? null, factor: d.presentacion_factor ? Number(d.presentacion_factor) : null,
  })) || []);
  const [busqueda, setBusqueda] = useState('');
  const [marcado, setMarcado] = useState(-1); // resultado marcado con ↑ ↓ (-1 = escribiendo)
  const [guardando, setGuardando] = useState(false);
  const ocupado = useRef(false); // un segundo Enter mientras guarda no hace nada
  const porId = useMemo(() => new Map(productos.map((p) => [String(p.id), p])), [productos]);

  // Al abrir: una lista nueva empieza por el proveedor; una existente, por el buscador
  useEffect(() => { setTimeout(() => enfocar(document.getElementById(compra ? 'compra-buscar' : 'compra-proveedor')), 30); }, []);

  const agregar = (p: Product, cantidad = 1) => setItems((prev) => (prev.some((i) => i.product_id === String(p.id))
    ? prev
    : [...prev, { product_id: String(p.id), product_name: p.name, cantidad, costo_unit: Math.round((Number(p.cost) || 0) * 10000) / 10000, unidad: p.unit }]));

  // Importar en la propia lista: si ya hay archivo se reemplaza (por si te equivocaste al elegirlo).
  const importar = async (archivo?: File, reemplazar = false) => {
    if (!archivo || importando) return;
    setImportando(true);
    const nuevo = await leerArchivo(archivo);
    setImportando(false);
    if (!nuevo) return;
    setArchivos(reemplazar ? [nuevo] : [...archivos, nuevo]);
    setTimeout(() => enfocar(document.getElementById('btn-importar-compra')), 40);
  };
  const pedirArchivo = async () => {
    if (archivos.length && !await confirmar('Ya hay un archivo en esta lista. ¿Importar otro y reemplazarlo?')) return;
    archivoRef.current?.click();
  };
  // Fase 2.4 · SUGERIR PEDIDO (un solo botón; antes había otro aparte, "Agregar stock bajo"). Por cada producto, lo
  // que más haga falta de: (1) lo que se vende por día (últimos 30 días, sin anuladas: fn_ventas_por_producto) ×
  // los días que debe alcanzar − lo que hay; (2) si está en o bajo su stock mínimo, lo de siempre (sugerida).
  // Con proveedor elegido, solo los productos que ya se le compraron (sus lotes). Lo que ya está en la lista se deja.
  const [dias, setDias] = useState('15');
  const [resumenSugerido, setResumenSugerido] = useState('');
  // Filtros de "Sugerir pedido" (pedido del usuario 23/10): una categoría y qué sugerir
  const [categoriaSugerir, setCategoriaSugerir] = useState('');
  const [queSugerir, setQueSugerir] = useState<'TODO' | 'VENTA' | 'MINIMO'>('TODO');
  // Cambiaste días, categoría o qué sugerir y todavía no presionaste "Sugerir pedido": el botón parpadea
  const [sinAplicar, setSinAplicar] = useState(false);
  const categorias = useMemo(() => [...new Set(productos.map((p) => p.category).filter(Boolean))].sort(), [productos]);
  const limpiarLista = async () => {
    if (!items.length) return;
    if (!await confirmar(`¿Quitar los ${items.length} productos de la lista?`)) return;
    setItems([]); setBorrador({}); setResumenSugerido('');
    setTimeout(() => enfocar(document.getElementById('compra-buscar')), 30);
  };
  const sugerirPedido = async () => {
    setSinAplicar(false);
    const d = Math.round(Number(dias));
    if (!d || d < 1 || d > 90) { await avisar('Escribe para cuántos días debe alcanzar el pedido (de 1 a 90).'); enfocar(document.getElementById('compra-dias')); return; }
    if (!productos.some((p) => p.vendido30 !== undefined)) { await avisar('No se pudo leer lo vendido de cada producto. Vuelve a abrir Inventario con internet.'); return; }
    let delProveedor: Set<string> | null = null;
    const prov = listaProveedores.find((x) => x.id === proveedorId);
    if (prov) {
      const { data } = await supabase.from('batches').select('product_id').eq('provider_id', prov.id);
      delProveedor = new Set(((data as { product_id: number }[] | null) || []).map((b) => String(b.product_id)));
      if (!delProveedor.size) {
        await avisar(`Todavía no hay lotes recibidos de ${prov.razon_social}: el sistema no sabe qué productos le compras.
Elige "— Sin proveedor —" para sugerir de todos los productos.`);
        enfocar(document.getElementById('compra-proveedor'));
        return;
      }
    }
    const sugeridos = productos
      .filter((p) => p.unit !== 'CONSUMO' && (!delProveedor || delProveedor.has(String(p.id))) && (!categoriaSugerir || p.category === categoriaSugerir))
      .map((p) => {
        const falta = (Number(p.vendido30 || 0) / 30) * d - Math.max(0, Number(p.quantity) || 0);
        const porVenta = queSugerir !== 'MINIMO' && falta > 0 ? (esPeso(p) ? Math.round(falta * 100) / 100 : Math.ceil(falta)) : 0;
        const porMinimo = queSugerir !== 'VENTA' && Number(p.quantity) <= Number(p.minStock) ? sugerida(p) : 0;
        return { p, cantidad: Math.max(porVenta, porMinimo), motivo: porVenta >= porMinimo ? 'venta' : 'minimo' };
      })
      .filter((x) => x.cantidad > 0);
    if (!sugeridos.length) {
      setResumenSugerido(`Nada que pedir${categoriaSugerir ? ` en ${categoriaSugerir}` : ''}: ${queSugerir === 'MINIMO' ? 'nada está bajo el stock mínimo' : queSugerir === 'VENTA' ? `con lo que hay alcanza para ${d} días` : `con lo que hay alcanza para ${d} días y nada está bajo el stock mínimo`}.`);
      return;
    }
    const nuevos = sugeridos.filter((x) => !items.some((i) => i.product_id === String(x.p.id)));
    nuevos.forEach(({ p, cantidad }) => agregar(p, cantidad));
    const porVenta = nuevos.filter((x) => x.motivo === 'venta').length;
    const porMinimo = nuevos.length - porVenta;
    const yaEstaban = sugeridos.length - nuevos.length;
    const motivos = [porVenta && `${porVenta} por lo que se vende (para ${d} días)`, porMinimo && `${porMinimo} por estar bajo el stock mínimo`].filter(Boolean).join(' y ');
    setResumenSugerido(nuevos.length
      ? `Se agregaron ${nuevos.length} producto(s): ${motivos}.${yaEstaban ? ` ${yaEstaban} ya estaban en la lista y no se cambiaron.` : ''} Revisa las cantidades antes de guardar.`
      : `Lo que hace falta ya está en la lista (${yaEstaban}); no se cambiaron sus cantidades.`);
  };
  // Lo que se está escribiendo en cada campo se guarda como TEXTO mientras tanto: antes se guardaba el número y,
  // al borrar, volvía a salir 0 (y al escribir quedaba "05"). Un campo en 0 se ve vacío (con un "0" gris de ayuda).
  const [borrador, setBorrador] = useState<Record<string, string>>({});
  // 28/11/2026: moneda al escribir el costo unitario de cada línea. Siempre se guarda en soles.
  const [monedaCosto, setMonedaCosto] = useState<Record<string, MonedaPrecio>>({});
  const [cambioCosto, setCambioCosto] = useState<Record<string, string>>({});
  const monedaDe = (id: string): MonedaPrecio => monedaCosto[id] || 'PEN';
  const cambioDe = (id: string): string => cambioCosto[id] || '';
  // Fase 1.2b: si la línea se pide por presentación (CAJA x12), se escribe en cajas y en costo por caja; se guarda en unidades
  const factorDe = (id: string) => Number(items.find((i) => i.product_id === id)?.factor) || 1;
  const valorCampo = (id: string, campo: 'cantidad' | 'costo_unit', numero: number) => {
    const f = factorDe(id);
    // 29/11/2026: lo que se escribe es DINERO y va por presentación (precio del rollo), con 2 decimales.
    // Por detrás se convierte a soles por unidad con 4 decimales al guardar.
    const mostrar = campo === 'cantidad'
      ? Math.round((numero / f) * 100) / 100
      : Math.round(numero * f * 100) / 100;
    return borrador[`${id}:${campo}`] ?? (mostrar === 0 ? '' : String(mostrar));
  };
  const costoEnSoles = (id: string, valor: string, moneda: MonedaPrecio, cambio: string) => {
    const f = factorDe(id);
    return Math.round((precioEnSoles(valor, moneda, cambio, 4) / f) * 10000) / 10000;
  };
  // Mientras no esté escrito el cambio, no se convierte nada: el número visible se conserva
  // (antes, al elegir USD se ponía a 0 y el dueño perdía lo que había escrito).
  const aplicarCosto = (id: string, valor: string, moneda: MonedaPrecio, cambio: string) => {
    if (esOtraMoneda(moneda) && !tipoCambioValido(moneda, cambio)) return;
    setItems((prev) => prev.map((i) => (i.product_id === id ? { ...i, costo_unit: costoEnSoles(id, valor, moneda, cambio) } : i)));
  };
  const valorCostoEscrito = (id: string) =>
    borrador[`${id}:costo_unit`] ?? valorCampo(id, 'costo_unit', items.find((i) => i.product_id === id)?.costo_unit || 0);
  const ponerMoneda = (id: string, moneda: MonedaPrecio) => {
    setMonedaCosto((prev) => ({ ...prev, [id]: moneda }));
    const valor = valorCostoEscrito(id);
    setBorrador((prev) => ({ ...prev, [`${id}:costo_unit`]: valor }));
    aplicarCosto(id, valor, moneda, cambioDe(id));
  };
  const ponerCambio = (id: string, cambio: string) => {
    setCambioCosto((prev) => ({ ...prev, [id]: cambio }));
    const valor = valorCostoEscrito(id);
    setBorrador((prev) => ({ ...prev, [`${id}:costo_unit`]: valor }));
    aplicarCosto(id, valor, monedaDe(id), cambio);
  };
  const cambiar = (id: string, campo: 'cantidad' | 'costo_unit', valor: string) => {
    setBorrador((prev) => ({ ...prev, [`${id}:${campo}`]: valor }));
    const f = factorDe(id);
    const n = Math.max(0, Number(valor) || 0);
    if (campo === 'cantidad') {
      setItems((prev) => prev.map((i) => (i.product_id === id ? { ...i, cantidad: n * f } : i)));
    } else {
      aplicarCosto(id, valor, monedaDe(id), cambioDe(id));
    }
  };
  // Pedir en unidades o en una presentación del producto (no cambia lo pedido: 5 cajas x12 siguen siendo 60 unidades)
  const cambiarPresentacion = (id: string, valor: string) => {
    const pr = presentacionesValidas(porId.get(id)?.presentaciones).find((x) => nombrePresentacion(x) === valor);
    setItems((prev) => prev.map((i) => (i.product_id === id ? { ...i, presentacion: pr ? valor : null, factor: pr ? pr.factor : null } : i)));
    setBorrador((prev) => { const { [`${id}:cantidad`]: _a, [`${id}:costo_unit`]: _b, ...resto } = prev; return resto; });
  };
  const soltarCampo = (id: string, campo: 'cantidad' | 'costo_unit') =>
    setBorrador((prev) => { const { [`${id}:${campo}`]: _, ...resto } = prev; return resto; });
  const quitar = (id: string, fila: number) => {
    setItems((prev) => prev.filter((x) => x.product_id !== id));
    setResumenSugerido('');
    // El foco pasa a la fila que quedó en su lugar (o al buscador si ya no hay)
    setTimeout(() => enfocar(cuerpo.current?.querySelector<HTMLElement>(`[data-nav="${fila},2"]`)
      || cuerpo.current?.querySelector<HTMLElement>(`[data-nav="${fila - 1},2"]`) || document.getElementById('compra-buscar')), 30);
  };

  // Desplegable: se abre al escribir (desde la 1ra letra) o con ↓ en el buscador vacío (todos, stock bajo primero)
  const [abierto, setAbierto] = useState(false);
  // El desplegable FLOTA sobre la ventana (posición fija bajo el buscador): antes iba dentro y la agrandaba,
  // y como la ventana está centrada, se movía entera. Se recalcula al desplazar o cambiar el tamaño.
  const [posLista, setPosLista] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  useEffect(() => {
    if (!abierto) { setPosLista(null); return; }
    const medir = () => {
      const input = document.getElementById('compra-buscar');
      const r = input?.getBoundingClientRect();
      if (!input || !r) return;
      const zoom = r.width / (input.offsetWidth || r.width) || 1; // Ajustes > Apariencia puede agrandar todo
      setPosLista({ top: (r.bottom + 4) / zoom, left: r.left / zoom, width: r.width / zoom,
        maxHeight: Math.max(120, Math.min(280, (window.innerHeight - r.bottom - 16) / zoom)) });
    };
    medir();
    window.addEventListener('resize', medir);
    window.addEventListener('scroll', medir, true);
    return () => { window.removeEventListener('resize', medir); window.removeEventListener('scroll', medir, true); };
  }, [abierto]);
  // TODOS los productos (antes se ocultaban los que ya estaban en la lista y parecía que faltaban); esos salen
  // marcados 'YA EN LA LISTA' y al elegirlos se va a su cantidad, sin duplicarlos
  const enLista = new Set(items.map((i) => i.product_id));
  const disponibles = productos;
  const resultados = !abierto ? [] : busqueda.trim()
    ? buscarYOrdenar(
        disponibles,
        busqueda,
        (p) => [p.name, p.code, p.barcode, (p as any).marca, (p as any).modelo, (p as any).medida, (p as any).laboratorio, (p as any).ubicacion],
      )
    : [...disponibles].sort((a, b) => Number(b.unit !== 'CONSUMO' && Number(b.quantity) <= Number(b.minStock)) - Number(a.unit !== 'CONSUMO' && Number(a.quantity) <= Number(a.minStock))
      || a.name.localeCompare(b.name));
  useEffect(() => { setMarcado(-1); }, [busqueda]);
  // El marcado siempre a la vista
  useEffect(() => { if (marcado >= 0) document.getElementById(`compra-resultado-${marcado}`)?.scrollIntoView({ block: 'nearest' }); }, [marcado]);
  const elegir = (p: Product) => {
    agregar(p);
    setBusqueda('');
    setAbierto(false);
    // Queda listo para escribir la cantidad del producto recién agregado
    setTimeout(() => enfocar(cuerpo.current?.querySelector<HTMLElement>(`[data-producto="${p.id}"] input`)), 30);
  };

  const teclasBuscador = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && !abierto) { e.preventDefault(); e.stopPropagation(); setAbierto(true); setMarcado(0); return; }
    if (e.key === 'Escape' && abierto && !busqueda) { e.preventDefault(); setAbierto(false); return; }
    if (resultados.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setMarcado((m) => Math.min(resultados.length - 1, m + 1)); return; }
      if (e.key === 'ArrowUp' && marcado >= 0) { e.preventDefault(); e.stopPropagation(); setMarcado((m) => m - 1); return; }
      if (e.key === 'Enter') { e.preventDefault(); elegir(resultados[Math.max(0, marcado)]); return; }
    }
    if (e.key === 'Escape' && busqueda) { e.preventDefault(); setBusqueda(''); setAbierto(false); return; }
    // Sin resultados: Enter pasa a la primera cantidad de la lista (o a Guardar)
    if (e.key === 'Enter') {
      e.preventDefault();
      enfocar(cuerpo.current?.querySelector<HTMLElement>('[data-producto] input') || document.getElementById('btn-guardar-compra'));
    }
  };

  const guardar = async () => {
    if (ocupado.current) return;
    const validos = items.filter((i) => i.cantidad > 0);
    if (!validos.length) { void avisar('Agrega al menos un producto con cantidad.'); return; }
    for (const i of validos) {
      const moneda = monedaDe(i.product_id);
      if (esOtraMoneda(moneda) && !tipoCambioValido(moneda, cambioDe(i.product_id))) {
        void avisar(`Escribe cuántos soles vale 1 ${simboloMonedaPrecio(moneda)} para ${i.product_name}.`);
        setTimeout(() => document.getElementById(`moneda-costo-${items.indexOf(i)}-cambio`)?.focus(), 30);
        return;
      }
    }
    ocupado.current = true;
    setGuardando(true);
    try {
      const prov = listaProveedores.find((p) => p.id === proveedorId);
      const id = compra?.id ?? Date.now();
      const cabecera = {
        provider_id: prov?.id || null, proveedor: prov?.razon_social || null, notas: notas.trim() || null,
        // 12/12/2026 (dueño): sin archivo se manda lista vacía; la base no acepta null («archivos» es NOT NULL).
        archivos,
      };
      const r1 = compra
        ? await supabase.from('compras').update(cabecera).eq('id', id)
        : await supabase.from('compras').insert([{ id, ...cabecera, estado: 'PENDIENTE', autor: autor || null }]);
      if (r1.error) throw r1.error;
      if (compra) {
        const r2 = await supabase.from('compras_detalle').delete().eq('compra_id', id);
        if (r2.error) throw r2.error;
      }
      const r3 = await supabase.from('compras_detalle').insert(validos.map((i) => ({
        compra_id: id, product_id: Number(i.product_id), product_name: i.product_name, cantidad: i.cantidad, costo_unit: i.costo_unit,
        presentacion: i.presentacion || null, presentacion_factor: i.presentacion ? i.factor : null,
      })));
      if (r3.error) throw r3.error;
      onCerrar(id);
    } catch (e: any) {
      void avisar(`No se pudo guardar la lista: ${e?.message || e}`);
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  return (
    <Ventana cuerpo={cuerpo} ancho="max-w-5xl" titulo={compra ? `Editar pedido #${String(compra.id).slice(-6)}` : 'Nueva lista de compras'} onCerrar={() => onCerrar(null)}
      pie={<>
        <span className="mr-auto self-center text-[10px] font-bold text-[var(--color-muted)] uppercase hidden sm:inline">Flechas para moverte · Enter siguiente · Esc o X para cerrar</span>
        {archivos.length > 0 && <span id="estado-importado" className="self-center text-[10px] font-bold text-[var(--color-success)]">{estadoAdjuntos(archivos)}</span>}
        <input ref={archivoRef} type="file" accept=".pdf,image/*" className="hidden" aria-label="Elegir PDF o foto para importar"
          onChange={(e) => { void importar(e.target.files?.[0], archivos.length > 0); e.target.value = ''; }} />
        {/* 28/11/2026: los tres botones van juntos en un solo grupo para que nunca se separen en varias filas. */}
        <div className="flex items-center gap-2 shrink-0">
          <button id="btn-importar-compra" type="button" data-nav={`${FILA_PIE},0`} disabled={importando || guardando}
            title={archivos.length ? 'Reemplazar el archivo importado' : 'Importar PDF o foto de la factura'}
            onClick={() => void pedirArchivo()} className={`${claseBoton} shrink-0 whitespace-nowrap bg-white text-[var(--color-ink)]`}>
            {importando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {archivos.length ? 'Importar de nuevo' : 'Importar PDF o foto'}
          </button>
          <button id="btn-guardar-compra" type="button" data-nav={`${FILA_PIE},1`} aria-disabled={guardando} onClick={() => void guardar()}
            className={`${claseBoton} shrink-0 whitespace-nowrap bg-[var(--color-ink)] text-[var(--color-accent)] ${guardando ? 'opacity-60' : ''}`}>{guardando ? 'Guardando...' : 'Guardar lista'}</button>
          {archivos.length > 0 && <button id="btn-quitar-importado-compra" type="button" data-nav={`${FILA_PIE},2`} onClick={() => { setArchivos([]); setTimeout(() => enfocar(document.getElementById('btn-importar-compra')), 30); }}
            className={`${claseBoton} shrink-0 whitespace-nowrap bg-white text-[var(--color-muted)]`}><X size={14} /> Quitar</button>}
        </div>
      </>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-ink)]">Proveedor (Enter para elegir)</span>
          <select id="compra-proveedor" data-nav="0,0" value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} onKeyDown={abrirLista} className={claseInput}>
            <option value="">— Sin proveedor —</option>
            {listaProveedores.map((p) => <option key={p.id} value={p.id}>{p.razon_social}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-ink)]">Nota para el proveedor (opcional)</span>
          <input id="compra-notas" data-nav="0,1" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={200} placeholder="Ej: entregar el lunes en la mañana"
            onKeyDown={(e) => siguienteCampo(e, cuerpo.current, 'btn-guardar-compra')} className={claseInput} />
        </label>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 flex items-stretch gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--color-muted)]" />
            <input id="compra-buscar" data-nav="1,0" data-esc-limpia={abierto || busqueda ? '1' : undefined} value={busqueda}
              onChange={(e) => { setBusqueda(e.target.value); setAbierto(true); }}
              onBlur={() => setTimeout(() => setAbierto(false), 150)}
              placeholder="Escribe para buscar o ↓ para ver todos..." onKeyDown={teclasBuscador} autoComplete="off"
              role="combobox" aria-expanded={abierto} aria-controls="compra-resultados"
              aria-activedescendant={marcado >= 0 ? `compra-resultado-${marcado}` : undefined}
              className={`${claseInput} pl-7`} />
          </div>
          <BotonEscanerCelular
            id="btn-escaner-compra"
            onScan={(codigo) => {
              const prod = buscarProductoPorCodigo(disponibles, codigo);
              if (prod) {
                elegir(prod);
              } else {
                setBusqueda(codigo);
                setAbierto(true);
              }
            }}
            titulo="Escanear producto para la lista de compra"
            className="!h-auto px-3"
          />
        </div>
        {/* 05/11/2026: sin "Sugerir pedido" (el dueño quiere la ventana solo para armar el pedido). Limpiar lista al lado del buscador */}
        <button id="btn-limpiar-compra" type="button" data-nav="1,1" onClick={() => void limpiarLista()} aria-disabled={!items.length}
          className={`${claseBoton} shrink-0 ${items.length
            ? 'bg-[var(--color-danger-bg)] text-[var(--color-danger)] border-[var(--color-danger)] hover:bg-[var(--color-danger)] hover:text-white focus:bg-[var(--color-danger)] focus:text-white'
            : 'bg-white text-[var(--color-muted)] border-[var(--color-border)] opacity-50 cursor-not-allowed'}`}>
          <Trash2 size={14} /> Limpiar lista
        </button>
      </div>
      {abierto && posLista && createPortal(
        <ul id="compra-resultados" role="listbox" aria-label="Productos" style={{ position: 'fixed', ...posLista }} className="z-[60] font-mono bg-white border-2 border-[var(--color-ink)] shadow-[4px_4px_0_0_var(--color-ink)] overflow-auto custom-scrollbar">
          {resultados.length === 0 ? (
            <li className="px-3 py-3 text-xs font-black uppercase text-[var(--color-muted)]">Sin resultados para "{busqueda}"</li>
          ) : resultados.map((p, i) => (
            <li key={p.id} id={`compra-resultado-${i}`} role="option" aria-selected={marcado === i}
              onMouseDown={(e) => { e.preventDefault(); elegir(p); }}
              className={`px-3 py-2 text-sm font-bold flex justify-between gap-2 cursor-pointer border-b border-[var(--color-border)] ${marcado === i ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-bg)]'}`}>
              <span className="truncate">{p.name}{enLista.has(String(p.id)) && <span className="ml-2 text-[10px] font-black uppercase opacity-70">· ya en la lista</span>}</span>
              <span className={`shrink-0 text-xs ${marcado === i ? '' : Number(p.quantity) <= Number(p.minStock) ? 'text-[var(--color-danger)]' : 'text-[var(--color-muted)]'}`}>stock {p.quantity} {unidadDe(p)}</span>
            </li>
          ))}
        </ul>, document.getElementById('root') ?? document.body)
      }

      {items.length === 0 ? (
        <p className="p-4 border-2 border-dashed border-[var(--color-border)] text-center text-xs font-black uppercase text-[var(--color-muted)]">
          Busca los productos del pedido arriba (escribe o presiona ↓ para ver todos).
        </p>
      ) : (
        // Sin la barra gruesa del navegador (como el Directorio de clientes); los títulos quedan fijos al desplazar
        <div className="overflow-auto min-h-0 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-white"><tr className="text-left text-[10px] uppercase tracking-widest text-[var(--color-muted)] border-b-2 border-[var(--color-border)]">
              <th className="p-2">Producto</th><th className="p-2 w-44">Stock</th><th className="p-2 w-56">Pedir</th><th className="p-2 w-56">Costo u.</th><th className="p-2 w-28 text-right">Subtotal</th><th className="w-10" />
            </tr></thead>
            <tbody>
              {items.map((i, n) => {
                const p = porId.get(i.product_id);
                const fila = 2 + n; // 0: proveedor y nota · 1: buscador y Limpiar lista · 2+: productos
                return (
                  <tr key={i.product_id} data-producto={i.product_id} className="border-t border-[var(--color-border)]">
                    <td className="p-2 font-black">{i.product_name}</td>
                    <td className={`p-2 font-bold whitespace-nowrap ${p && Number(p.quantity) <= Number(p.minStock) ? 'text-[var(--color-danger)]' : 'text-[var(--color-muted)]'}`}>{p ? `${p.quantity} / mín ${p.minStock} ${unidadDe(p)}` : '-'}
                      {p?.vendido30 !== undefined && <span className="block text-[11px] font-bold text-[var(--color-muted)]">{Number(p.vendido30) > 0 ? `vendió ${esPeso(p) ? Math.round(Number(p.vendido30) * 100) / 100 : Math.round(Number(p.vendido30))}${esPeso(p) ? ` ${unidadDe(p)}` : ''} en 30 días` : 'sin ventas en 30 días'}</span>}</td>
                    <td className="p-2"><div className="flex items-center gap-1"><input type="number" data-nav={`${fila},0`} min="0" step={esPeso(p) ? '0.01' : '1'}
                      value={valorCampo(i.product_id, 'cantidad', i.cantidad)} placeholder="0"
                      onChange={(e) => cambiar(i.product_id, 'cantidad', e.target.value)} onBlur={() => soltarCampo(i.product_id, 'cantidad')}
                      onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => siguienteCampo(e, cuerpo.current, 'btn-guardar-compra')}
                      className={claseInputCantidad} aria-label={`Cantidad de ${i.product_name}`} />
                      {presentacionesValidas(p?.presentaciones).length > 0 ? (
                        <select data-nav={`${fila},0.5`} value={i.presentacion || ''} onChange={(e) => cambiarPresentacion(i.product_id, e.target.value)} onKeyDown={abrirLista}
                          aria-label={`Pedir ${i.product_name} en`} className="w-24 shrink-0 border-2 border-[var(--color-border)] bg-[var(--color-bg)] p-1 text-[10px] font-black uppercase outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]">
                          <option value="">{unidadDe(p)}</option>
                          {presentacionesValidas(p?.presentaciones).map((x) => <option key={nombrePresentacion(x)} value={nombrePresentacion(x)}>{nombrePresentacion(x)}</option>)}
                        </select>
                      ) : <span className="w-8 shrink-0 text-[10px] font-black text-[var(--color-muted)]">{unidadDe(p)}</span>}
                      </div>{i.presentacion && <span className="block text-[10px] font-bold text-[var(--color-info)]">= {i.cantidad} {unidadDe(p)}</span>}</td>
                    <td className="p-2">
                      <div className="min-w-0"><input type="number" data-nav={`${fila},1`} min="0" step="0.01"
                        value={valorCampo(i.product_id, 'costo_unit', i.costo_unit)} placeholder="0"
                        onChange={(e) => cambiar(i.product_id, 'costo_unit', e.target.value)}
                        onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => siguienteCampo(e, cuerpo.current, 'btn-guardar-compra')}
                        className={claseInput} aria-label={`Costo de ${i.product_name}`} /></div>
                      <div className="mt-1">
                        <SelectorMonedaPrecio id={`moneda-costo-${n}`} moneda={monedaDe(i.product_id)} cambio={cambioDe(i.product_id)}
                          onMoneda={(m) => ponerMoneda(i.product_id, m)} onCambio={(c) => ponerCambio(i.product_id, c)}
                          compacto soloSimbolo claseControl={claseSelectorCompra} anchoMoneda="w-[60px]" anchoCambio="w-[64px]"
                          dataNavMoneda={`${fila},1.2`} dataNavCambio={`${fila},1.4`} etiqueta={`costo de ${i.product_name}`} />
                      </div>
                    </td>
                    <td className="p-2 text-right font-black whitespace-nowrap">{soles(i.cantidad * i.costo_unit)}</td>
                    <td className="p-2"><button type="button" data-nav={`${fila},2`} onClick={() => quitar(i.product_id, fila)} aria-label={`Quitar ${i.product_name}`} title="Quitar (Enter)"
                      className="p-1 text-[var(--color-muted)] hover:text-[var(--color-danger)] focus:outline-none focus:ring-2 focus:ring-[var(--color-danger)] cursor-pointer"><Trash2 size={14} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-right text-sm font-black text-[var(--color-ink)] mt-2">Total aprox. {soles(totalDe(items))}</p>
        </div>
      )}
    </Ventana>
  );
};

// ======================================================= Recibir: crea los lotes
const RecibirCompra: React.FC<{
  compra: Compra; productos: Product[]; soloRecibe: boolean; onCerrar: (cambios: { id: string; quantity: number }[] | null) => void;
}> = ({ compra, productos, soloRecibe, onCerrar }) => {
  const cuerpo = useRef<HTMLDivElement>(null);
  // Lo que ya entró en un intento anterior (tiene lote) no se vuelve a ingresar
  const [filas, setFilas] = useState(compra.compras_detalle.filter((d) => d.batch_id == null).map((d) => {
    // 29/11/2026: si la línea se pidió por presentación (ROLLO x100 MT), en Recibir se muestra
    // y se escribe en rollos: 1 rollo a S/ 50. Por detrás se sigue guardando 100 M y S/ 0.50 por metro.
    const factor = Number(d.presentacion_factor) > 1 ? Number(d.presentacion_factor) : 1;
    return {
      detalle_id: d.id, product_id: String(d.product_id), product_name: d.product_name,
      presentacion: d.presentacion ?? null, factor: Number(d.presentacion_factor) > 1 ? Number(d.presentacion_factor) : null,
      pedida: Number(d.cantidad),
      llego: String(Math.round((Number(d.cantidad) / factor) * 100) / 100),
      costo: String(Math.round((Number(d.costo_unit) * factor) * 100) / 100), vence: '',
      vino: true, // casilla "¿Llegó?": desmarcado = no vino (cantidad 0, sus campos se apagan)
    };
  }));
  const [documento, setDocumento] = useState('');
  // La moneda se elige al revisar la factura; el lote se crea siempre con el costo en soles.
  const [monedaCosto, setMonedaCosto] = useState<Record<string, MonedaPrecio>>({});
  const [cambioCosto, setCambioCosto] = useState<Record<string, string>>({});
  const monedaDe = (id: string): MonedaPrecio => monedaCosto[id] || 'PEN';
  const cambioDe = (id: string): string => cambioCosto[id] || '';
  const [guardando, setGuardando] = useState(false);
  const ocupado = useRef(false); // un segundo Enter mientras ingresa no hace nada (no duplica lotes)
  const porId = useMemo(() => new Map(productos.map((p) => [String(p.id), p])), [productos]);
  const cambiar = (i: number, campo: 'llego' | 'costo' | 'vence', valor: string) => setFilas((prev) => prev.map((f, j) => (j === i ? { ...f, [campo]: valor } : f)));
  const factorDe = (f: (typeof filas)[number]) => Number(f.factor) > 1 ? Number(f.factor) : 1;
  // Lo que el dueño escribe en «Llegó» y en «Costo» va en la presentación elegida (rollos, cajas…).
  // Para el servidor se convierte a unidades (metros) y a soles por unidad, como siempre.
  const cantidadDe = (f: (typeof filas)[number]) => (f.vino ? Math.max(0, Number(f.llego) || 0) * factorDe(f) : 0);
  const costoEnSoles = (f: (typeof filas)[number]) => {
    const enSoles = precioEnSoles(f.costo, monedaDe(String(f.detalle_id)), cambioDe(String(f.detalle_id)), 4);
    return Math.round((enSoles / factorDe(f)) * 10000) / 10000;
  };
  const total = filas.reduce((t, f) => t + cantidadDe(f) * costoEnSoles(f), 0);
  const todos = filas.length > 0 && filas.every((f) => f.vino);
  const algunos = filas.some((f) => f.vino);
  const marcar = (i: number) => setFilas((prev) => prev.map((f, j) => (j === i ? { ...f, vino: !f.vino } : f)));
  const marcarTodos = () => setFilas((prev) => prev.map((f) => ({ ...f, vino: !todos })));
  // Casillas: Espacio (o Enter) marca / desmarca
  const teclaCasilla = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.click(); }
  };
  // Vencimiento: Enter abre el calendario (ahí se elige con flechas y Enter, y el selector vuelve a la fecha);
  // Supr la borra. El botón ✕ de al lado también la borra (y el selector vuelve a la fecha).
  const limpiarFecha = (i: number) => {
    cambiar(i, 'vence', '');
    setTimeout(() => cuerpo.current?.querySelector<HTMLElement>(`[data-nav="${2 + i},3"]`)?.focus(), 0);
  };
  const teclaFecha = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === 'Delete') { e.preventDefault(); limpiarFecha(i); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* sin calendario: se escribe dd/mm/aaaa */ }
  };

  useEffect(() => { setTimeout(() => enfocar(document.getElementById('compra-documento')), 30); }, []);

  // Lo hace el SERVIDOR (fn_recibir_compra): todo o nada, y quién recibió sale de la sesión.
  // Con solo "Recibir pedidos" el costo no se manda: el servidor usa el de la lista (lo puso el admin).
  const recibir = async () => {
    if (ocupado.current) return;
    const llegan = filas.filter((f) => cantidadDe(f) > 0);
    if (!llegan.length) { void avisar('Escribe cuánto llegó de al menos un producto.'); return; }
    for (const f of llegan) {
      const moneda = monedaDe(String(f.detalle_id));
      if (!soloRecibe && esOtraMoneda(moneda) && !tipoCambioValido(moneda, cambioDe(String(f.detalle_id)))) {
        void avisar(`Escribe cuántos soles vale 1 ${simboloMonedaPrecio(moneda)} para ${f.product_name}.`);
        setTimeout(() => document.getElementById(`moneda-costo-${filas.indexOf(f)}-cambio`)?.focus(), 30);
        return;
      }
    }
    ocupado.current = true;
    const pregunta = soloRecibe
      ? `¿Confirmas que llegaron ${llegan.length} producto(s)?\nSe ingresarán al inventario con tu nombre.`
      : `¿Ingresar al inventario ${llegan.length} producto(s) por ${soles(total)}?\nSe creará un lote por cada producto.`;
    if (!await confirmar(pregunta)) { ocupado.current = false; return; }
    setGuardando(true);
    const items = filas.map((f) => ({
      detalle_id: f.detalle_id, cantidad: cantidadDe(f), vence: f.vino ? f.vence || null : null,
      ...(soloRecibe ? {} : { costo: costoEnSoles(f) }),
    }));
    const { data, error } = await supabase.rpc('fn_recibir_compra', { p_compra_id: compra.id, p_items: items, p_documento: documento.trim() || null });
    setGuardando(false);
    ocupado.current = false;
    if (error) { void avisar(`⚠️ No se pudo recibir el pedido.\n\n${error.message}\n\nNo se ingresó nada: puedes intentarlo de nuevo.`); return; }
    const cambios = ((data as any)?.cambios || []) as { id: string; quantity: number }[];
    await avisar(`✅ Pedido recibido: ${(data as any)?.lotes ?? 0} lote(s) creado(s). El stock ya está actualizado.`);
    onCerrar(cambios);
  };

  return (
    <Ventana cuerpo={cuerpo} titulo={`Recibir pedido #${String(compra.id).slice(-6)} · ${compra.proveedor || 'Sin proveedor'}`} onCerrar={() => onCerrar(null)}
      pie={<>
        {!soloRecibe && <span className="mr-auto self-center text-sm font-black text-[var(--color-ink)]">Total: {soles(total)}</span>}
        <button id="btn-confirmar-recepcion" type="button" data-nav={`${FILA_PIE},1`} aria-disabled={guardando} onClick={() => void recibir()}
          className={`${claseBoton} bg-[var(--color-ink)] text-[var(--color-accent)] ${guardando ? 'opacity-60' : ''}`}>
          {guardando ? <><Loader2 size={14} className="animate-spin" /> Ingresando...</> : <><PackageCheck size={14} /> {soloRecibe ? 'Confirmar recepción' : 'Ingresar al inventario'}</>}
        </button>
      </>}>
      <p className="text-[11px] font-bold text-[var(--color-muted)]">
        {soloRecibe
          ? 'Marca lo que llegó y cuenta cuánto. Lo que no vino, desmárcalo. Flechas para moverte · Espacio marca · Enter siguiente.'
          : 'Marca lo que llegó y revisa cantidad y costo según la factura (si se pidió en rollos o cajas, se escribe en rollos o cajas). Lo que no vino, desmárcalo. Flechas para moverte · Espacio marca · Enter siguiente.'}
      </p>
      <label className="space-y-1 max-w-sm">
        <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-ink)]">N° de factura o boleta (opcional)</span>
        <input id="compra-documento" data-nav="0,0" value={documento} onChange={(e) => setDocumento(e.target.value)} maxLength={40} placeholder="Ej: F001-000123"
          onKeyDown={(e) => siguienteCampo(e, cuerpo.current, 'btn-confirmar-recepcion')} className={claseInput} />
      </label>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-[10px] uppercase tracking-widest text-[var(--color-muted)]">
            <th className="p-1 w-16">
              <label className="flex items-center gap-1.5 cursor-pointer" title="Marcar o desmarcar todos">
                <input id="recibir-todos" type="checkbox" data-nav="1,0" checked={todos} onChange={marcarTodos} onKeyDown={teclaCasilla}
                  ref={(el) => { if (el) el.indeterminate = algunos && !todos; }} className={claseCasilla} aria-label="Llegó todo" />
                Todo
              </label>
            </th>
            <th className="p-1">Producto</th><th className="p-1 w-32">Pedido</th><th className="p-1 w-32">Llegó</th>
            {!soloRecibe && <th className="p-1 w-56">Costo {filas.some((f) => factorDe(f) > 1) ? 'x presentación' : 'u.'}</th>}
            <th className="p-1 w-48">Vence (opcional)</th>
          </tr></thead>
          <tbody>
            {filas.map((f, i) => {
              const p = porId.get(f.product_id);
              const fila = 2 + i;
              const enter = (e: React.KeyboardEvent) => siguienteCampo(e, cuerpo.current, 'btn-confirmar-recepcion');
              return (
                <tr key={f.detalle_id} className={`border-t border-[var(--color-border)] ${f.vino ? '' : 'opacity-50'}`}>
                  <td className="p-1">
                    <input type="checkbox" data-nav={`${fila},0`} checked={f.vino} onChange={() => marcar(i)} onKeyDown={teclaCasilla}
                      className={claseCasilla} aria-label={`Llegó ${f.product_name}`} />
                  </td>
                  <td className="p-1 font-black"><span className={f.vino ? '' : 'line-through'}>{f.product_name}</span>{!f.vino && <span className="block text-[10px] font-bold text-[var(--color-danger)]">No vino</span>}</td>
                  <td className="p-1 font-bold text-[var(--color-muted)]"><span data-presentacion-recibir className="whitespace-nowrap">{cantidadPedida({ presentacion: f.presentacion, presentacion_factor: f.factor }, f.pedida, unidadDe(p))}</span></td>
                  <td className="p-1"><div className="flex items-center gap-1"><input type="number" data-nav={`${fila},1`} min="0" step={esPeso(p) ? '0.01' : '1'} value={f.vino ? f.llego : '0'} disabled={!f.vino} placeholder="0" onFocus={(e) => e.currentTarget.select()} onChange={(e) => cambiar(i, 'llego', e.target.value)} onKeyDown={enter} className={`${claseInput} min-w-[4.5rem]`} aria-label={`Llegó de ${f.product_name}${factorDe(f) > 1 ? ` en ${f.presentacion}` : ''}`} />
                    <span className="shrink-0 text-[10px] font-black text-[var(--color-muted)]">{factorDe(f) > 1 ? f.presentacion : unidadDe(p)}</span></div>
                    {factorDe(f) > 1 && <span data-llegado-unidades className="block text-[10px] font-bold text-[var(--color-info)]">= {cantidadDe(f)} {unidadDe(p)}</span>}</td>
                  {!soloRecibe && <td className="p-1">
                    {factorDe(f) > 1 && <span data-costo-presentacion className="block text-[10px] font-bold text-[var(--color-info)]">Costo por {f.presentacion}</span>}
                    <div className="min-w-0"><input type="number" data-nav={`${fila},2`} min="0" step="0.01" value={f.costo} disabled={!f.vino} placeholder="0" onFocus={(e) => e.currentTarget.select()} onChange={(e) => cambiar(i, 'costo', e.target.value)} onKeyDown={enter} className={claseInput} aria-label={`Costo ${factorDe(f) > 1 ? `por ${f.presentacion} de` : 'de'} ${f.product_name}`} /></div>
                    <div className="mt-1">
                      <SelectorMonedaPrecio id={`moneda-costo-${i}`} moneda={monedaDe(String(f.detalle_id))} cambio={cambioDe(String(f.detalle_id))}
                        onMoneda={(m) => setMonedaCosto((prev) => ({ ...prev, [String(f.detalle_id)]: m }))}
                        onCambio={(c) => setCambioCosto((prev) => ({ ...prev, [String(f.detalle_id)]: c }))}
                        deshabilitado={!f.vino} compacto soloSimbolo claseControl={claseSelectorCompra}
                        anchoMoneda="w-[60px]" anchoCambio="w-[64px]" dataNavMoneda={`${fila},2.2`} dataNavCambio={`${fila},2.4`}
                        etiqueta={`costo de ${f.product_name}`} />
                    </div>
                  </td>}
                  <td className="p-1"><div className="flex items-center gap-1">
                    <input type="date" data-nav={`${fila},3`} value={f.vence} disabled={!f.vino} onChange={(e) => cambiar(i, 'vence', e.target.value)} onKeyDown={(e) => teclaFecha(e, i)} className={claseInput} aria-label={`Vencimiento de ${f.product_name}`} />
                    {/* Limpiar la fecha (apagado si no hay fecha: el selector lo salta) */}
                    <button type="button" data-nav={`${fila},4`} disabled={!f.vino || !f.vence} onClick={() => limpiarFecha(i)}
                      title="Quitar la fecha (Supr)" aria-label={`Quitar vencimiento de ${f.product_name}`}
                      className="shrink-0 p-1.5 border-2 border-[var(--color-border)] bg-white text-[var(--color-muted)] hover:text-[var(--color-danger)] hover:border-[var(--color-danger)] focus:outline-none focus:ring-4 focus:ring-[var(--color-accent)] cursor-pointer disabled:opacity-30 disabled:cursor-default">
                      <X size={14} />
                    </button>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Ventana>
  );
};
