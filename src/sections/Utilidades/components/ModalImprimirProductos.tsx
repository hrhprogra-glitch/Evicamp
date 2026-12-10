// Utilidades › Imprimir productos (25/11/2026; 10/12/2026: categorías extra, buscador, elegir productos
// uno por uno y columnas de detalle — pedido del dueño «imprimir solo mangueras, cada producto con su detalle»): listado A4/PDF de los productos ACTIVOS,
// con categorías elegibles con casillas, columnas opcionales y una columna en blanco
// para anotar la CANTIDAD A PEDIR. Igual que en Inventario: el stock se calcula
// con lotes y variantes, no solo products.quantity.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Search, X } from 'lucide-react';
import { buscarYOrdenar } from '../../../utils/busqueda';
import { presentacionesValidas, nombrePresentacion } from '../../../utils/presentaciones';
import { supabase } from '../../../db/supabase';
import { traerTodo } from '../../../utils/traerTodo';
import { useCerrarConEscape } from '../../../utils/useCerrarConEscape';
import { avisar } from '../../../utils/dialogos';
import { fechaLocalPeru } from '../../../utils/ingresos';
import { formatearMonto } from '../../../utils/formato';
import { useEmpresaComprobante } from '../../Salidas/empresa';
import logoSiumax from '../../../assets/logo.png';

interface Props {
  onClose: () => void;
}

type Columna = 'codigo' | 'nombre' | 'categoria' | 'medida' | 'detalle' | 'presentacion' | 'stock' | 'costo' | 'precio' | 'ubicacion' | 'pedido';
type Columnas = Record<Columna, boolean>;

interface ProductoImprimir {
  id: string | number;
  code: string;
  name: string;
  category: string;
  categorias: string[];   // principal + otras categorías
  detalle: string;        // marca · modelo · medida
  presentacion: string;   // ej. ROLLO x100
  costo: number;
  ubicacion: string;
  stock: number;
  minStock: number;
  unit: string;
  price: number;
}

const COLUMNAS: { id: Columna; etiqueta: string }[] = [
  { id: 'codigo', etiqueta: 'CÓDIGO' },
  { id: 'nombre', etiqueta: 'NOMBRE' },
  { id: 'categoria', etiqueta: 'CATEGORÍA' },
  { id: 'medida', etiqueta: 'MEDIDA' },
  { id: 'detalle', etiqueta: 'MARCA / MODELO' },
  { id: 'presentacion', etiqueta: 'PRESENTACIÓN' },
  { id: 'stock', etiqueta: 'STOCK' },
  { id: 'costo', etiqueta: 'COSTO' },
  { id: 'precio', etiqueta: 'PRECIO' },
  { id: 'ubicacion', etiqueta: 'UBICACIÓN' },
  { id: 'pedido', etiqueta: 'CANT. A PEDIR' },
];

const escaparHtml = (valor: unknown) => String(valor ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Rojo = sin stock o por debajo del mínimo; naranja = a punto de agotarse.
// Si el producto no tiene mínimo configurado (lo común en Nego), "a punto" es 5 o menos.
const claseStock = (p: ProductoImprimir) => {
  if (String(p.unit || '').toUpperCase().includes('CONSUMO')) return 'bien';
  const stock = Number(p.stock) || 0;
  const minimo = Number(p.minStock) || 0;
  if (stock <= 0 || (minimo > 0 && stock <= minimo)) return 'bajo';
  if (minimo > 0 ? stock <= minimo * 2 : stock <= 5) return 'punto';
  return 'bien';
};

export const ModalImprimirProductos: React.FC<Props> = ({ onClose }) => {
  const [productos, setProductos] = useState<ProductoImprimir[]>([]);
  const [cargando, setCargando] = useState(true);
  // null = todas las categorías marcadas. Al desmarcar una se guarda el conjunto elegido.
  const [categoriasSeleccionadas, setCategoriasSeleccionadas] = useState<Set<string> | null>(null);
  const [columnas, setColumnas] = useState<Columnas>({
    codigo: true, nombre: true, categoria: true, medida: true, detalle: false, presentacion: false, stock: true, costo: false, precio: false, ubicacion: false, pedido: true,
  });
  const marco = useRef<HTMLIFrameElement>(null);
  // Buscador y productos quitados a mano de la hoja (por defecto van todos los que pasan el filtro).
  const [buscar, setBuscar] = useState('');
  const [quitados, setQuitados] = useState<Set<string>>(new Set());
  const empresa = useEmpresaComprobante();

  const cerrar = () => {
    onClose();
    setTimeout(() => document.getElementById('btn-imprimir-productos-utilidades')?.focus(), 50);
  };
  useCerrarConEscape(true, cerrar);

  // Solo se consulta cuando se abre la ventana; traerTodo respeta la copia sin internet.
  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      setCargando(true);
      const [resProductos, resLotes, resVariantes] = await Promise.all([
        traerTodo<any>(() => supabase.from('products')
          .select('id, name, code, category, categorias_extra, quantity, min_stock, price, cost_price, unit, weight_unit, control_type, tiene_variantes, is_active, marca, modelo, medida, ubicacion, presentaciones')
          .eq('is_active', 1).order('name').order('id')),
        traerTodo<any>(() => supabase.from('batches').select('id, product_id, quantity').order('id')),
        traerTodo<any>(() => supabase.from('product_variants').select('id, product_id, quantity, is_active').eq('is_active', 1).order('id')),
      ]);
      if (!vivo) return;
      if (resProductos.error) {
        console.error('Error cargando productos para imprimir:', resProductos.error);
        setCargando(false);
        await avisar('No se pudieron cargar los productos para imprimir. Revisa la conexión e inténtalo de nuevo.');
        return;
      }
      if (resLotes.error) console.error('Error cargando lotes para imprimir:', resLotes.error);
      if (resVariantes.error) console.error('Error cargando variantes para imprimir:', resVariantes.error);

      const lotesPorProducto = new Map<string, any[]>();
      (resLotes.data || []).forEach((l: any) => {
        const clave = String(l.product_id);
        if (!lotesPorProducto.has(clave)) lotesPorProducto.set(clave, []);
        lotesPorProducto.get(clave)!.push(l);
      });
      const variantesPorProducto = new Map<string, any[]>();
      (resVariantes.data || []).forEach((v: any) => {
        const clave = String(v.product_id);
        if (!variantesPorProducto.has(clave)) variantesPorProducto.set(clave, []);
        variantesPorProducto.get(clave)!.push(v);
      });

      const lista: ProductoImprimir[] = (resProductos.data || []).map((p: any) => {
        const lotes = lotesPorProducto.get(String(p.id)) || [];
        const variantes = variantesPorProducto.get(String(p.id)) || [];
        const stockBase = lotes.length
          ? lotes.reduce((sum: number, l: any) => sum + (Number(l.quantity) || 0), 0)
          : (Number(p.quantity) || 0);
        const stockVariantes = variantes.reduce((sum: number, v: any) => sum + (Number(v.quantity) || 0), 0);
        const tieneVariantes = Boolean(p.tiene_variantes || variantes.length);
        return {
          id: p.id,
          code: p.code || 'NO-SKU',
          name: p.name || 'SIN NOMBRE',
          category: p.category || 'GENERAL',
          categorias: Array.from(new Set([p.category || 'GENERAL', ...(Array.isArray(p.categorias_extra) ? p.categorias_extra : [])]
            .map((c: string) => String(c || '').trim().toUpperCase()).filter(Boolean))),
          detalle: [p.marca, p.modelo, p.medida].map((x: any) => String(x || '').trim()).filter(Boolean).join(' · '),
          presentacion: presentacionesValidas(p.presentaciones).map(nombrePresentacion).join(', '),
          costo: Number(p.cost_price) || 0,
          ubicacion: String(p.ubicacion || '').trim(),
          stock: tieneVariantes ? stockVariantes + stockBase : stockBase,
          minStock: Number(p.min_stock) || 0,
          unit: p.unit || p.weight_unit || (p.control_type === 'WEIGHT' ? 'KG' : 'UND'),
          price: Number(p.price) || 0,
        };
      });
      setProductos(lista);
      setCategoriasSeleccionadas(null);
      setCargando(false);
    };
    void cargar();
    return () => { vivo = false; };
  }, []);

  const categorias = useMemo(
    () => Array.from(new Set(productos.flatMap((p) => p.categorias))).sort((a, b) => a.localeCompare(b)),
    [productos],
  );
  const todasCategorias = categoriasSeleccionadas === null || categoriasSeleccionadas.size === categorias.length;
  // Pasan el filtro: su categoría principal O una de sus otras categorías está elegida, y coinciden con el buscador.
  const candidatos = useMemo(() => {
    const porCategoria = productos.filter((p) => todasCategorias || p.categorias.some((c) => categoriasSeleccionadas!.has(c)));
    return buscar.trim() ? buscarYOrdenar(porCategoria, buscar, (p) => [p.name, p.code, p.detalle], (a, b) => a.name.localeCompare(b.name)) : porCategoria;
  }, [productos, todasCategorias, categoriasSeleccionadas, buscar]);
  // Lo que se imprime: los candidatos menos los que se desmarcaron uno por uno.
  const filtrados = useMemo(() => candidatos.filter((p) => !quitados.has(String(p.id))), [candidatos, quitados]);
  const alternarProducto = (id: string | number) => setQuitados((prev) => {
    const s2 = new Set(prev); const k = String(id);
    if (s2.has(k)) s2.delete(k); else s2.add(k);
    return s2;
  });
  const marcarTodosProductos = (marcar: boolean) => setQuitados(marcar ? new Set() : new Set(candidatos.map((p) => String(p.id))));
  const columnasActivas = COLUMNAS.filter((c) => columnas[c.id]);

  const alternarCategoria = (cat: string) => {
    setCategoriasSeleccionadas((prev) => {
      const elegidas = prev === null ? new Set(categorias) : new Set(prev);
      if (elegidas.has(cat)) elegidas.delete(cat);
      else elegidas.add(cat);
      return elegidas;
    });
  };

  const marcarTodasCategorias = (marcadas: boolean) => {
    setCategoriasSeleccionadas(marcadas ? null : new Set<string>());
  };

  const alternarColumna = (id: Columna) => {
    setColumnas((prev) => {
      const siguiente = { ...prev, [id]: !prev[id] };
      // Siempre debe quedar una columna con datos (CANT. A PEDIR no cuenta).
      if (!COLUMNAS.some((c) => c.id !== 'pedido' && siguiente[c.id])) return prev;
      return siguiente;
    });
  };

  // Flechas recorren los controles de la ventana; espacio marca casillas.
  const idsNavegacion = useMemo(() => [
    'casilla-todas-categorias',
    ...categorias.map((_, i) => `casilla-categoria-${i}`),
    ...COLUMNAS.map((c) => `casilla-${c.id}`),
    'buscador-imprimir-productos', 'btn-marcar-todos-productos', 'btn-ninguno-productos',
    ...candidatos.slice(0, 300).map((p) => `casilla-producto-${p.id}`),
    'btn-imprimir-productos-hoja',
  ], [categorias, candidatos]);

  useEffect(() => {
    const manejar = (e: KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const id = (document.activeElement as HTMLElement | null)?.id || '';
      // En el buscador ← → mueven el cursor del texto, no el selector.
      if (id === 'buscador-imprimir-productos' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      const actual = idsNavegacion.indexOf(id);
      const paso = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const destino = actual < 0 ? 0 : Math.min(idsNavegacion.length - 1, Math.max(0, actual + paso));
      e.preventDefault();
      e.stopPropagation();
      document.getElementById(idsNavegacion[destino])?.focus();
    };
    window.addEventListener('keydown', manejar, true);
    return () => window.removeEventListener('keydown', manejar, true);
  }, [idsNavegacion]);

  // Al cerrar la ventana de impresión del navegador, el selector vuelve al botón Imprimir.
  useEffect(() => {
    const recuperar = () => setTimeout(() => {
      const activo = document.activeElement;
      if (!activo || activo === document.body || activo.tagName === 'IFRAME') {
        document.getElementById('btn-imprimir-productos-hoja')?.focus();
      }
    }, 80);
    window.addEventListener('focus', recuperar);
    return () => window.removeEventListener('focus', recuperar);
  }, []);

  const valorCelda = (id: Columna, p: ProductoImprimir) => {
    if (id === 'pedido') return ''; // espacio en blanco para anotar a mano
    if (id === 'codigo') return escaparHtml(p.code);
    if (id === 'nombre') return escaparHtml(p.name);
    if (id === 'categoria') return escaparHtml(p.categorias.join(', '));
    if (id === 'medida') return escaparHtml(p.unit);
    if (id === 'detalle') return escaparHtml(p.detalle || '—');
    if (id === 'presentacion') return escaparHtml(p.presentacion || '—');
    if (id === 'ubicacion') return escaparHtml(p.ubicacion || '—');
    if (id === 'costo') return `S/ ${formatearMonto(p.costo)}`;
    if (id === 'stock') return escaparHtml(`${p.stock.toLocaleString('es-PE', { maximumFractionDigits: 3 })} ${p.unit}`.trim());
    return `S/ ${formatearMonto(p.price)}`;
  };

  const html = useMemo(() => {
    const claseColumna = (id: Columna) =>
      id === 'pedido' ? ' class="pedido"' : (id === 'stock' || id === 'precio' || id === 'costo') ? ' class="num"' : id === 'medida' ? ' class="centro"' : '';
    const cabeceras = columnasActivas
      .map((c) => `<th${claseColumna(c.id)}>${c.etiqueta}</th>`).join('');
    const filas = filtrados.map((p) => `<tr class="${claseStock(p)}">${columnasActivas.map((c) =>
      `<td${claseColumna(c.id)}>${valorCelda(c.id, p)}</td>`).join('')}</tr>`).join('');
    const nombreEmpresa = escaparHtml(empresa.nombre || 'ECO SISTEMAS URH');
    const logo = escaparHtml(empresa.logo || logoSiumax);
    const ruc = empresa.ruc ? `<small>RUC: ${escaparHtml(empresa.ruc)}</small>` : '';
    const telefono = empresa.telefono ? `<small>Tel.: ${escaparHtml(empresa.telefono)}</small>` : '';
    const filtroTexto = buscar.trim() ? ` · BÚSQUEDA: "${buscar.trim().toUpperCase()}"` : '';
    const subtitulo = (todasCategorias
      ? 'TODAS LAS CATEGORÍAS'
      : categoriasSeleccionadas && categoriasSeleccionadas.size > 0
        ? `${categoriasSeleccionadas.size} CATEGORÍA(S) ELEGIDA(S)`
        : 'SIN CATEGORÍAS ELEGIDAS') + filtroTexto;
    return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>Listado de productos</title>
<style>
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; font-size: 10px; }
.cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; border-top: 5px solid #111; border-bottom: 1px solid #111; padding: 12px 14px 10px; margin-bottom: 12px; }
.marca { display: flex; align-items: center; gap: 12px; min-width: 0; }
.logo { width: 52px; height: 42px; object-fit: contain; object-position: left center; }
.empresa { font-size: 14px; font-weight: 800; letter-spacing: .5px; }
.empresa small { display: block; font-size: 9px; font-weight: normal; margin-top: 2px; }
.titulo { text-align: right; line-height: 1.35; }
.titulo strong { font-size: 15px; letter-spacing: 1.5px; }
.titulo div { font-size: 9px; margin-top: 3px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; border-top: 3px double #111; }
th, td { border: 1px solid #111; padding: 5px 6px; text-align: left; vertical-align: middle; overflow-wrap: anywhere; }
th { background: #1f2937; color: #fff; font-size: 9px; text-transform: uppercase; letter-spacing: .6px; text-align: center; }
th:first-child, td:first-child { border-left: 2px solid #111; }
th:last-child, td:last-child { border-right: 2px solid #111; }
tbody tr:nth-child(even) td { background: #f3f4f6; }
tbody tr.bajo td:not(.pedido) { color: #b91c1c; font-weight: 800; background: #fef2f2 !important; }
tbody tr.punto td:not(.pedido) { color: #b45309; font-weight: 800; background: #fffbeb !important; }
tbody tr.bien td:not(.pedido) { color: #111; }
tbody td { height: 21px; }
th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
td.centro { text-align: center; }
th.pedido, td.pedido { width: 96px; text-align: center; }
td.pedido { background: #fff !important; border-bottom: 2px solid #111; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
tfoot td { background: #e8e8e8; font-weight: bold; border-top: 2px solid #111; }
.pie { display: flex; justify-content: space-between; margin-top: 8px; padding-top: 4px; border-top: 1px solid #111; font-size: 8px; color: #444; }
.leyenda i { display: inline-block; width: 8px; height: 8px; border: 1px solid #111; margin-left: 9px; vertical-align: middle; }
.leyenda i:first-child { margin-left: 0; }
.leyenda .rojo { background: #b91c1c; }
.leyenda .naranja { background: #b45309; }
.leyenda .negro { background: #111; }
@media screen { html, body { overflow: hidden !important; } }
</style></head><body>
<div class="cabecera">
  <div class="marca"><img class="logo" src="${logo}" alt="Logo de la empresa"><div class="empresa">${nombreEmpresa}${ruc}${telefono}</div></div>
  <div class="titulo"><strong>LISTADO DE PRODUCTOS</strong><div>${escaparHtml(subtitulo)}</div><div>Fecha: ${escaparHtml(fechaLocalPeru())}</div></div>
</div>
<table><thead><tr>${cabeceras}</tr></thead><tbody>${filas}</tbody>
<tfoot><tr><td colspan="${columnasActivas.length}">Total: ${filtrados.length} producto(s)</td></tr></tfoot></table>
<div class="pie"><span>SiuMax Nego · productos activos</span><span class="leyenda"><i class="rojo"></i> Bajo <i class="naranja"></i> Por pedir <i class="negro"></i> OK</span></div>
</body></html>`;
  }, [filtrados, columnasActivas, todasCategorias, categoriasSeleccionadas, empresa, buscar]);

  const ajustarAlto = () => {
    const doc = marco.current?.contentDocument;
    if (marco.current && doc) {
      marco.current.style.height = `${Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight || 0) + 2}px`;
      // Al imprimir, el foco entra a la hoja: Escape debe cerrar la ventana igual que en el resto del sistema.
      doc.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
    }
  };

  const imprimir = () => {
    const ventana = marco.current?.contentWindow;
    if (!ventana) return;
    ventana.focus();
    ventana.print();
    // Terminada la impresión, el teclado vuelve al botón de la ventana (no se queda dentro del iframe).
    document.getElementById('btn-imprimir-productos-hoja')?.focus();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 font-mono" role="dialog" aria-modal="true" aria-label="Imprimir productos">
      <div className="ventana-sobria w-full max-w-5xl flex flex-col max-h-[calc(94dvh/var(--ui-zoom))]">
        <div className="ventana-cabecera">
          <div className="flex items-center gap-3 min-w-0">
            <div className="ventana-cabecera__icono"><Printer size={18} /></div>
            <div className="min-w-0">
              <h2 className="ventana-cabecera__titulo">Imprimir productos</h2>
              <p className="ventana-cabecera__subtitulo">Productos activos · hoja A4 / PDF</p>
            </div>
          </div>
          <button id="btn-cerrar-imprimir-productos" type="button" onClick={cerrar} title="Cerrar (Esc)" className="ventana-cerrar"><X size={18} /></button>
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto custom-scrollbar flex flex-col gap-3 min-h-0">
          {/* Una sola fila en pantallas anchas: categorías | columnas | total y botón de imprimir. */}
          <div className="flex flex-wrap items-stretch gap-3">
            <fieldset className="border-2 border-[var(--color-border)] p-3 flex-1 min-w-[240px]">
              <legend className="px-1 text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">Categorías a imprimir</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 max-h-28 overflow-y-auto custom-scrollbar">
                <label className="flex items-center gap-2 text-[11px] font-black uppercase text-[var(--color-ink)] cursor-pointer border-b-2 border-[var(--color-border)] pb-1">
                  <input id="casilla-todas-categorias" type="checkbox" checked={todasCategorias}
                    onChange={(e) => marcarTodasCategorias(e.target.checked)} disabled={cargando}
                    style={{ accentColor: 'var(--color-accent)' }} />
                  Todas
                </label>
                {categorias.map((cat, i) => (
                  <label key={cat} className="flex items-center gap-2 text-[11px] font-bold text-[var(--color-ink)] cursor-pointer">
                    <input id={`casilla-categoria-${i}`} type="checkbox" data-categoria={cat}
                      checked={todasCategorias || (categoriasSeleccionadas?.has(cat) ?? false)}
                      onChange={() => alternarCategoria(cat)} disabled={cargando}
                      style={{ accentColor: 'var(--color-accent)' }} />
                    <span className="truncate" title={cat}>{cat}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="border-2 border-[var(--color-border)] p-3 flex-1 min-w-[240px]">
              <legend className="px-1 text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">Columnas a imprimir</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1">
                {COLUMNAS.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-[11px] font-bold uppercase text-[var(--color-ink)] cursor-pointer">
                    <input id={`casilla-${c.id}`} type="checkbox" data-columna={c.id} checked={columnas[c.id]}
                      onChange={() => alternarColumna(c.id)}
                      style={{ accentColor: 'var(--color-accent)' }} />
                    {c.etiqueta}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col justify-between gap-2 min-w-[190px]">
              <p className="text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">
                {cargando ? 'Cargando productos…' : `${filtrados.length} producto(s) para imprimir`}
              </p>
              <button id="btn-imprimir-productos-hoja" type="button" onClick={imprimir} disabled={cargando || filtrados.length === 0}
                className="w-full h-12 px-4 flex items-center justify-center gap-2 border-2 border-[var(--color-ink)] bg-[var(--color-ink)] text-white font-black uppercase tracking-wider text-xs cursor-pointer hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] disabled:opacity-40 disabled:cursor-not-allowed">
                {/* 10/12/2026 (dueño): el botón se veía apagado (boton-cabecera le quitaba el color); ahora es el principal. */}
                <Printer size={16} /> Imprimir / PDF
              </button>
            </div>
          </div>

          {!cargando && (
            <fieldset className="border-2 border-[var(--color-border)] p-3">
              <legend className="px-1 text-[10px] font-black uppercase tracking-widest text-[var(--color-muted)]">Productos a imprimir · {filtrados.length} de {candidatos.length}</legend>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <div className="buscador-sobrio flex-1 min-w-[220px]">
                  <div className="buscador-sobrio__icono"><Search size={16} /></div>
                  <input id="buscador-imprimir-productos" type="search" value={buscar} autoComplete="off"
                    onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre, código o marca (ej. manguera)" aria-label="Buscar productos para imprimir" />
                </div>
                <button id="btn-marcar-todos-productos" type="button" onClick={() => marcarTodosProductos(true)} className="boton-cabecera px-3 py-2 text-[10px]">Marcar todos</button>
                <button id="btn-ninguno-productos" type="button" onClick={() => marcarTodosProductos(false)} className="boton-cabecera px-3 py-2 text-[10px]">Ninguno</button>
              </div>
              <div id="lista-imprimir-productos" className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 max-h-44 overflow-y-auto custom-scrollbar border border-[var(--color-border)] p-2">
                {candidatos.length === 0 && <p className="text-[11px] text-[var(--color-muted)]">Ningún producto con esas categorías o búsqueda.</p>}
                {candidatos.slice(0, 300).map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-[11px] font-bold text-[var(--color-ink)] cursor-pointer min-w-0">
                    <input id={`casilla-producto-${p.id}`} type="checkbox" checked={!quitados.has(String(p.id))}
                      onChange={() => alternarProducto(p.id)} style={{ accentColor: 'var(--color-accent)' }} />
                    <span className="truncate uppercase" title={p.name}>{p.name}</span>
                    <span className="shrink-0 text-[10px] text-[var(--color-muted)]">{p.unit}</span>
                  </label>
                ))}
                {candidatos.length > 300 && <p className="text-[10px] text-[var(--color-muted)] sm:col-span-2">Se muestran 300 en la lista; usa el buscador para ver los demás (igual se imprimen todos los marcados).</p>}
              </div>
            </fieldset>
          )}

          {!cargando && (
            <div className="bg-[var(--color-bg)] border-2 border-[var(--color-border)] p-2 sm:p-3">
              <iframe ref={marco} title="Vista previa del listado de productos" srcDoc={html} tabIndex={-1}
                onLoad={ajustarAlto} scrolling="no"
                className="w-full min-h-[220px] bg-white border border-[var(--color-border)] pointer-events-none block overflow-hidden" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
