// 10/12/2026 (dueño): las herramientas ya no se prestan desde Inventario › Herramientas; se registran en la
// SALIDA: qué herramienta, cuántas y quién se la lleva. Después, en el detalle, quién la devolvió y cuándo.
// La base calcula "en uso" sola (trigger sobre herramientas_prestamos): aquí solo se manda lo elegido.
import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Wrench, X } from 'lucide-react';
import { supabase } from '../../../db/supabase';
import { avisar } from '../../../utils/dialogos';
import { buscarYOrdenar } from '../../../utils/busqueda';

export type HerramientaElegida = { herramienta_id: number; nombre: string; cantidad: number; trabajador_id: number | null };
type HerramientaCatalogo = { id: number; nombre: string; marca: string | null; cantidad_total: number; cantidad_en_uso: number; estado: string };

/** Registra en la base las herramientas que se lleva el personal de una salida ya guardada. */
export const registrarHerramientasSalida = async (salidaId: number, lista: HerramientaElegida[]) => {
  if (!salidaId || lista.length === 0) return;
  const { error } = await supabase.rpc('fn_salida_prestar_herramientas', {
    p_salida_id: salidaId,
    p_items: lista.map((h) => ({ herramienta_id: h.herramienta_id, cantidad: h.cantidad, trabajador_id: h.trabajador_id })),
  });
  if (error) throw error;
};

const campoCls = 'w-full p-2 min-h-[40px] border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none';

export const BloqueHerramientasSalida: React.FC<{
  abierto: boolean;
  elegidas: HerramientaElegida[];
  onCambiar: (lista: HerramientaElegida[]) => void;
  personal: { id: number; nombre: string }[];
}> = ({ abierto, elegidas, onCambiar, personal }) => {
  const [catalogo, setCatalogo] = useState<HerramientaCatalogo[]>([]);
  const [sel, setSel] = useState('');
  const [texto, setTexto] = useState('');
  const [listaAbierta, setListaAbierta] = useState(false);
  const [idx, setIdx] = useState(-1);
  const [cant, setCant] = useState('1');
  const [quien, setQuien] = useState('');

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    supabase.from('herramientas').select('id, nombre, marca, cantidad_total, cantidad_en_uso, estado').order('nombre')
      .then(({ data }: { data: HerramientaCatalogo[] | null }) => { if (vivo) setCatalogo(data || []); });
    return () => { vivo = false; };
  }, [abierto]);

  // Quien se la lleva: por defecto el primero del personal asignado.
  useEffect(() => {
    if (!personal.some((p) => String(p.id) === quien)) setQuien(personal[0] ? String(personal[0].id) : '');
  }, [personal, quien]);

  // Disponibles = total − en uso − lo ya elegido en esta salida.
  const disponibles = useMemo(() => {
    const m = new Map<number, number>();
    catalogo.forEach((h) => {
      const ya = elegidas.filter((e) => e.herramienta_id === h.id).reduce((s, e) => s + e.cantidad, 0);
      m.set(h.id, Math.max(0, h.cantidad_total - h.cantidad_en_uso - ya));
    });
    return m;
  }, [catalogo, elegidas]);
  const opciones = useMemo(() => catalogo.filter((h) => h.estado === 'OPERATIVO'), [catalogo]);
  const resultados = useMemo(
    () => buscarYOrdenar(opciones, texto, (h) => [h.nombre, h.marca || '']).slice(0, 40),
    [opciones, texto]
  );

  const elegir = (h: HerramientaCatalogo) => {
    if ((disponibles.get(h.id) || 0) <= 0) { void avisar(`«${h.nombre}» no tiene unidades disponibles.`); return; }
    setSel(String(h.id));
    setTexto(h.nombre);
    setListaAbierta(false);
    window.setTimeout(() => document.getElementById('input-cantidad-herramienta-salida')?.focus(), 30);
  };

  // 10/12/2026 (dueño): la lista NO se abre sola al llegar el selector; se abre al escribir o con Enter.
  // Nada queda marcado hasta bajar con ↓. Enter sin haber elegido nada cierra la lista y se queda lo que había
  // (si lo escrito es exactamente el nombre de una herramienta, queda elegida). Nunca toma la primera por su cuenta.
  const alTeclearBuscador = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && listaAbierta && resultados.length > 0) {
      e.preventDefault(); e.stopPropagation();
      setIdx((i) => Math.min(i + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp' && listaAbierta && idx >= 0) {
      e.preventDefault(); e.stopPropagation();
      setIdx((i) => i - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (listaAbierta && idx >= 0 && resultados[idx]) { elegir(resultados[idx]); return; }
      if (!listaAbierta) { setIdx(-1); setListaAbierta(true); return; }
      setListaAbierta(false);
      if (!sel) {
        const exacta = opciones.find((h) => h.nombre.trim().toUpperCase() === texto.trim().toUpperCase());
        if (exacta && (disponibles.get(exacta.id) || 0) > 0) { setSel(String(exacta.id)); setTexto(exacta.nombre); }
      }
    } else if (e.key === 'Escape' && listaAbierta) {
      e.preventDefault(); e.stopPropagation(); // cierra solo la lista, no la ventana
      setListaAbierta(false);
    }
  };
  useEffect(() => {
    if (listaAbierta) document.getElementById(`opcion-herramienta-salida-${idx}`)?.scrollIntoView({ block: 'nearest' });
  }, [idx, listaAbierta]);

  const agregar = () => {
    const h = catalogo.find((x) => String(x.id) === sel);
    if (!h) { void avisar('Busca y elige la herramienta que se llevan'); document.getElementById('buscar-herramienta-salida')?.focus(); return; }
    const n = Math.trunc(Number(cant));
    if (!Number.isFinite(n) || n <= 0) { void avisar('Escribe cuántas se llevan (número entero)'); return; }
    const disp = disponibles.get(h.id) || 0;
    if (n > disp) { void avisar(`«${h.nombre}»: solo hay ${disp} disponible(s).`); return; }
    const trabajador = quien ? Number(quien) : null;
    const existe = elegidas.find((e) => e.herramienta_id === h.id && e.trabajador_id === trabajador);
    onCambiar(existe
      ? elegidas.map((e) => (e === existe ? { ...e, cantidad: e.cantidad + n } : e))
      : [...elegidas, { herramienta_id: h.id, nombre: h.nombre, cantidad: n, trabajador_id: trabajador }]);
    setSel('');
    setTexto('');
    setCant('1');
    document.getElementById('buscar-herramienta-salida')?.focus();
    setListaAbierta(false);
  };

  const nombreDe = (id: number | null) => personal.find((p) => p.id === id)?.nombre || 'Sin asignar';

  return (
    <div id="bloque-herramientas-salida" className="border-2 border-[var(--color-border)] p-3 bg-[var(--color-surface)] space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Wrench size={15} className="text-[var(--color-muted)]" />
        <span className="font-black uppercase text-[12px] sm:text-[13px] text-[var(--color-ink)]">Herramientas que se llevan</span>
        <span className="text-[10.5px] font-semibold text-[var(--color-muted)]">· Opcional: quién se lleva cada herramienta (se devuelve desde el detalle)</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,2.2fr)_90px_minmax(0,1.3fr)_auto] gap-2 items-center">
        {/* 10/12/2026 (dueño): buscador desplegable, como el del cliente. Escribe → la lista muestra las que
            coinciden → ↑↓ elige, Enter (o clic) la toma y el selector pasa a la cantidad; Esc cierra la lista. */}
        <div className="relative min-w-0" data-permitir-salto-enter data-evitar-iman-teclado>
          <input id="buscar-herramienta-salida" type="text" value={texto} autoComplete="off"
            placeholder="BUSCA LA HERRAMIENTA (NOMBRE O MARCA)" aria-label="Buscar herramienta"
            role="combobox" aria-expanded={listaAbierta} aria-controls="lista-herramientas-salida"
            onChange={(e) => { setTexto(e.target.value); setSel(''); setListaAbierta(true); setIdx(-1); }}
            onBlur={() => window.setTimeout(() => setListaAbierta(false), 150)}
            onKeyDown={alTeclearBuscador}
            className={campoCls} />
          {listaAbierta && (
            <div id="lista-herramientas-salida" role="listbox"
              className="absolute left-0 right-0 top-full z-[70] border-2 border-[var(--color-ink)] bg-[var(--color-surface)] max-h-56 overflow-y-auto custom-scrollbar divide-y divide-[var(--color-border)]">
              {resultados.length === 0 && <div className="p-2 text-[11px] text-[var(--color-muted)]">No hay herramientas con ese nombre</div>}
              {resultados.map((h, i) => {
                const d = disponibles.get(h.id) || 0;
                return (
                  <button key={h.id} id={`opcion-herramienta-salida-${i}`} type="button" role="option" aria-selected={i === idx}
                    disabled={d <= 0} tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(h)}
                    className={`w-full text-left px-2 py-1.5 text-[11px] font-bold uppercase flex items-center justify-between gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${i === idx ? 'bg-[var(--color-ink)] text-white' : 'hover:bg-black/5 text-[var(--color-ink)]'}`}>
                    <span className="truncate">{h.nombre}{h.marca ? ` · ${h.marca}` : ''}</span>
                    <span className="shrink-0 font-black">{d > 0 ? `disp. ${d}` : 'sin disponibles'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <input id="input-cantidad-herramienta-salida" type="number" inputMode="numeric" min={1} step={1} value={cant}
          onChange={(e) => setCant(e.target.value.replace(/[^\d]/g, ''))}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault(); }}
          className={`${campoCls} text-center`} aria-label="Cantidad de la herramienta" />
        <select id="select-quien-herramienta-salida" value={quien} onChange={(e) => setQuien(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} className={campoCls} aria-label="Quién se la lleva"
          disabled={personal.length === 0} title={personal.length === 0 ? 'Primero marca el personal asignado' : 'Quién se la lleva'}>
          {personal.length === 0 && <option value="">MARCA EL PERSONAL ARRIBA</option>}
          {personal.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <button id="btn-agregar-herramienta-salida" type="button" onClick={agregar}
          className="h-10 px-3 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] font-black uppercase text-[11px] flex items-center justify-center gap-1 cursor-pointer hover:bg-[var(--color-ink)] hover:text-white whitespace-nowrap">
          <Plus size={14} /> Agregar
        </button>
      </div>
      {elegidas.length > 0 && (
        <table className="w-full text-left text-[11px] border border-[var(--color-border)]">
          <thead className="bg-[var(--color-bg)] font-black uppercase text-[var(--color-ink)]">
            <tr><th className="p-1.5">Herramienta</th><th className="p-1.5 w-16 text-center">Cant.</th><th className="p-1.5">Se la lleva</th><th className="p-1.5 w-10 text-center">Quitar</th></tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {elegidas.map((e, idx) => (
              <tr key={`${e.herramienta_id}-${e.trabajador_id}`}>
                <td className="p-1.5 font-bold uppercase">{e.nombre}</td>
                <td className="p-1.5 text-center font-black">{e.cantidad}</td>
                <td className="p-1.5 uppercase">{nombreDe(e.trabajador_id)}</td>
                <td className="p-1.5 text-center">
                  <button id={`btn-quitar-herramienta-salida-${idx}`} type="button" title="Quitar" aria-label={`Quitar ${e.nombre}`}
                    onClick={() => onCambiar(elegidas.filter((x) => x !== e))}
                    className="p-0.5 text-[var(--color-muted)] hover:text-red-700 cursor-pointer"><X size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

// ===================== DETALLE DE LA SALIDA: quién se llevó / quién devolvió =====================
type Prestamo = {
  id: number; herramienta_id: number; cantidad: number; estado: 'PRESTADO' | 'DEVUELTO';
  trabajador_id: number | null; trabajador_nombre: string; fecha_prestamo: string; fecha_devolucion: string | null;
  devuelto_por_nombre: string | null; herramienta?: { nombre: string; marca: string | null } | null;
};
const fechaHora = (v: string | null) => (v ? new Date(v).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const hoyISO = () => new Date().toISOString().slice(0, 10);

export const HerramientasDetalleSalida: React.FC<{
  salidaId: number;
  codigo: string;
  trabajadores: { id: number; nombre: string; cargo?: string | null }[];
  onCambio?: () => void;
}> = ({ salidaId, codigo, trabajadores, onCambio }) => {
  const [lista, setLista] = useState<Prestamo[]>([]);
  const [abierta, setAbierta] = useState(false);

  const cargar = async () => {
    const { data } = await supabase.from('herramientas_prestamos')
      .select('id, herramienta_id, cantidad, estado, trabajador_id, trabajador_nombre, fecha_prestamo, fecha_devolucion, devuelto_por_nombre, herramienta:herramientas(nombre, marca)')
      .eq('salida_id', salidaId).order('fecha_prestamo').order('id');
    setLista((data || []) as unknown as Prestamo[]);
  };
  useEffect(() => { if (salidaId) void cargar(); }, [salidaId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendientes = lista.filter((p) => p.estado === 'PRESTADO');
  return (
    <div id="bloque-herramientas-detalle">
      <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
        <p className="font-black uppercase text-[var(--color-ink)] flex items-center gap-2"><Wrench size={14} /> Herramientas</p>
        {pendientes.length > 0 && (
          <button id="btn-abrir-devolver-herramientas" type="button" onClick={() => setAbierta(true)}
            className="px-3 py-1 border-2 border-[var(--color-ink)] font-black uppercase text-xs cursor-pointer hover:bg-[var(--color-ink)] hover:text-white">
            Devolver herramientas
          </button>
        )}
      </div>
      {lista.length === 0 ? (
        <p className="text-[var(--color-muted)] italic">Esta salida no llevó herramientas.</p>
      ) : (
        <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[var(--color-ink)] text-white font-black uppercase">
              <tr>
                <th className="p-2">Herramienta</th><th className="p-2 w-14 text-center">Cant.</th>
                <th className="p-2">Se la llevó</th><th className="p-2">Estado</th><th className="p-2">La devolvió</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {lista.map((p) => (
                <tr key={p.id}>
                  <td className="p-2 font-bold uppercase">{p.herramienta?.nombre || `#${p.herramienta_id}`}</td>
                  <td className="p-2 text-center font-black">{p.cantidad}</td>
                  <td className="p-2 uppercase">{p.trabajador_nombre}<span className="block normal-case text-[var(--color-muted)]">{fechaHora(p.fecha_prestamo)}</span></td>
                  <td className="p-2">
                    {p.estado === 'PRESTADO'
                      ? <span className="bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 text-[10px] font-black uppercase whitespace-nowrap">En uso</span>
                      : <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 text-[10px] font-black uppercase whitespace-nowrap">Devuelta</span>}
                  </td>
                  <td className="p-2 uppercase">{p.estado === 'DEVUELTO'
                    ? <>{p.devuelto_por_nombre || '—'}<span className="block normal-case text-[var(--color-muted)]">{fechaHora(p.fecha_devolucion)}</span></>
                    : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {abierta && (
        <ModalDevolverHerramientas codigo={codigo} salidaId={salidaId} pendientes={pendientes} trabajadores={trabajadores}
          onClose={() => setAbierta(false)}
          onListo={async () => { setAbierta(false); await cargar(); onCambio?.(); }} />
      )}
    </div>
  );
};

const ModalDevolverHerramientas: React.FC<{
  codigo: string; salidaId: number; pendientes: Prestamo[];
  trabajadores: { id: number; nombre: string; cargo?: string | null }[];
  onClose: () => void; onListo: () => void;
}> = ({ codigo, salidaId, pendientes, trabajadores, onClose, onListo }) => {
  const [cant, setCant] = useState<Record<number, string>>(() => Object.fromEntries(pendientes.map((p) => [p.id, String(p.cantidad)])));
  const [quien, setQuien] = useState(() => String(pendientes[0]?.trabajador_id || ''));
  const [fecha, setFecha] = useState(hoyISO);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => document.querySelector<HTMLInputElement>('#modal-devolver-herramientas input[data-devolver-herr]')?.focus(), 50);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', esc, true); };
  }, [onClose]);

  const confirmarDevolucion = async () => {
    if (guardando) return;
    const items = pendientes
      .map((p) => ({ prestamo_id: p.id, cantidad: Math.min(Math.trunc(Number(cant[p.id] || 0)), p.cantidad) }))
      .filter((x) => x.cantidad > 0);
    if (items.length === 0) { void avisar('Escribe cuántas herramientas se devuelven'); return; }
    setGuardando(true);
    try {
      const { error } = await supabase.rpc('fn_salida_devolver_herramientas', {
        p_salida_id: salidaId, p_items: items,
        p_trabajador_id: quien ? Number(quien) : null,
        p_fecha: fecha ? new Date(`${fecha}T12:00:00`).toISOString() : null,
      });
      if (error) throw error;
      await avisar('Herramientas devueltas. Ya están disponibles en el almacén.');
      onListo();
    } catch (err: any) {
      void avisar(err?.message || 'No se pudo registrar la devolución de herramientas');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] flex items-center justify-center p-2 sm:p-4 font-mono">
      <div id="modal-devolver-herramientas" className="ventana-sobria bg-[var(--color-surface)] w-full max-w-3xl border-2 border-[var(--color-ink)] flex flex-col max-h-[calc(94dvh/var(--ui-zoom))] overflow-hidden">
        <div style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties} className="ventana-cabecera px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="ventana-cabecera__icono"><Wrench size={20} /></div>
            <div>
              <h2 className="ventana-cabecera__titulo">Devolver herramientas</h2>
              <p className="ventana-cabecera__subtitulo">Salida {codigo} · quién las devuelve y cuántas</p>
            </div>
          </div>
          <button id="btn-cerrar-devolver-herramientas" type="button" onClick={onClose} className="ventana-cerrar" title="Cerrar (Escape)"><X size={18} /></button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 text-xs space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="select-quien-devuelve-herramientas" className="block font-black uppercase mb-1">Quién las devuelve</label>
              <select id="select-quien-devuelve-herramientas" value={quien} onChange={(e) => setQuien(e.target.value)} className={campoCls}>
                <option value="">-- NO ESPECIFICAR --</option>
                {trabajadores.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.cargo ? ` (${t.cargo})` : ''}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="input-fecha-devuelve-herramientas" className="block font-black uppercase mb-1">Fecha de la devolución</label>
              <input id="input-fecha-devuelve-herramientas" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={campoCls} />
            </div>
          </div>
          <table data-tabla-campos="true" className="w-full text-left text-[11px] border-2 border-[var(--color-border)]">
            <thead className="bg-[var(--color-ink)] text-white font-black uppercase">
              <tr><th className="p-2">Herramienta</th><th className="p-2">Se la llevó</th><th className="p-2 w-16 text-center">En uso</th><th className="p-2 w-28">Devuelve</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {pendientes.map((p) => (
                <tr key={p.id}>
                  <td className="p-2 font-bold uppercase">{p.herramienta?.nombre || `#${p.herramienta_id}`}</td>
                  <td className="p-2 uppercase">{p.trabajador_nombre}</td>
                  <td className="p-2 text-center font-black">{p.cantidad}</td>
                  <td className="p-1">
                    <input id={`input-devolver-herramienta-${p.id}`} data-devolver-herr="true" type="number" inputMode="numeric" min={0} max={p.cantidad} step={1}
                      value={cant[p.id] ?? ''} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setCant((c) => ({ ...c, [p.id]: e.target.value.replace(/[^\d]/g, '') }))}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault(); }}
                      className={`${campoCls} text-right`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="bg-[var(--color-bg)] p-3 sm:p-4 border-t-2 border-[var(--color-ink)] flex items-center justify-end shrink-0">
          <button id="btn-confirmar-devolver-herramientas" type="button" disabled={guardando} onClick={() => void confirmarDevolucion()}
            className="px-6 py-2 bg-[var(--color-ink)] text-white font-black uppercase tracking-wider hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer disabled:opacity-50">
            {guardando ? 'Registrando...' : 'Registrar devolución'}
          </button>
        </div>
      </div>
    </div>
  );
};
