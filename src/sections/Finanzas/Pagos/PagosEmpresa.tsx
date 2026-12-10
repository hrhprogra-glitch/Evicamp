// Finanzas › PAGOS (10/12/2026, pedido del dueño): préstamos, luz, agua, Verisure… con fecha de vencimiento,
// repetición y días de aviso; al marcar pagado se guarda método, N° de factura/recibo y su foto/PDF, y si se
// repite se crea solo el siguiente (fn_marcar_pago_empresa). Los pendientes salen en la Agenda y en la alarma.
// Estilo SiuMax Sobrio (igual que Inventario › Productos). Solo administradores.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCambiosEn } from '../../../utils/cambiosDatos';
import { CalendarClock, CheckCircle2, Edit2, FileText, Paperclip, Plus, Receipt, Search, Trash2, X } from 'lucide-react';
import { supabase } from '../../../db/supabase';
import { avisar, confirmar } from '../../../utils/dialogos';
import { useCerrarConEscape } from '../../../utils/useCerrarConEscape';
import { buscarYOrdenar } from '../../../utils/busqueda';
import { formatearMonto } from '../../../utils/formato';
import { useEmpleado } from '../../../utils/permisos';
import {
  METODOS_PAGO, REPETIR, TIPOS_PAGO, avisoDePago, fechaCorta, fijarPagosConAviso, hoyPeru, leerArchivoPago, necesitaAviso, tipoPago,
  type ArchivoPago, type PagoEmpresa, type RepetirPago,
} from '../../../utils/pagosEmpresa';

const campoCls = 'w-full min-h-[42px] p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none text-xs';
const etiquetaCls = 'block text-[11px] font-black uppercase tracking-wider text-[var(--color-ink)] mb-1';

const claseNivel: Record<string, string> = {
  VENCIDO: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)] border-[var(--color-danger)]',
  HOY: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)] border-[var(--color-danger)]',
  PRONTO: 'bg-amber-100 text-amber-800 border-amber-400',
  AL_DIA: 'bg-[var(--color-bg-2)] text-[var(--color-ink)] border-[var(--color-border)]',
  PAGADO: 'bg-[var(--color-accent-bg)] text-[var(--color-accent)] border-[var(--color-accent)]',
};

const abrirArchivo = (a: ArchivoPago) => {
  const w = window.open('', '_blank');
  if (!w) { void avisar('El navegador bloqueó la ventana. Permite ventanas emergentes para ver el comprobante.'); return; }
  w.document.title = a.nombre;
  w.document.body.style.margin = '0';
  w.document.body.innerHTML = a.tipo.startsWith('image/')
    ? `<img src="${a.data}" style="max-width:100%;display:block;margin:auto">`
    : `<iframe src="${a.data}" style="border:0;width:100vw;height:100vh"></iframe>`;
};

export const PagosEmpresa: React.FC<{ pestanas?: React.ReactNode }> = ({ pestanas }) => {
  const empleado = useEmpleado();
  const [pagos, setPagos] = useState<PagoEmpresa[]>([]);
  const [cargando, setCargando] = useState(true);
  const [filtro, setFiltro] = useState<'PENDIENTES' | 'PAGADOS' | 'TODOS'>('PENDIENTES');
  const [buscar, setBuscar] = useState('');
  const [editando, setEditando] = useState<PagoEmpresa | 'nuevo' | null>(null);
  const [pagando, setPagando] = useState<PagoEmpresa | null>(null);

  const cargar = async () => {
    const { data, error } = await supabase.from('pagos_empresa').select('*').order('fecha_vencimiento').order('id');
    if (error) { void avisar(`No se pudieron cargar los pagos: ${error.message}`); setCargando(false); return; }
    const lista = (data || []) as PagoEmpresa[];
    setPagos(lista);
    fijarPagosConAviso(lista.filter((p) => necesitaAviso(p)).length);
    setCargando(false);
  };
  useEffect(() => { void cargar(); }, []);
  // 10/12/2026: lo que otra PC cambia aparece solo, sin refrescar (utils/cambiosDatos.ts).
  useCambiosEn(['pagos'], () => { void cargar(); });

  const hoy = hoyPeru();
  const pendientes = pagos.filter((p) => p.estado === 'PENDIENTE');
  const vencidos = pendientes.filter((p) => avisoDePago(p, hoy).nivel === 'VENCIDO');
  const pronto = pendientes.filter((p) => ['HOY', 'PRONTO'].includes(avisoDePago(p, hoy).nivel));
  const mes = hoy.slice(0, 7);
  const totalMes = pendientes.filter((p) => p.fecha_vencimiento.slice(0, 7) <= mes).reduce((s, p) => s + Number(p.monto || 0), 0);

  const visibles = useMemo(() => {
    const base = pagos.filter((p) => filtro === 'TODOS' || (filtro === 'PENDIENTES' ? p.estado === 'PENDIENTE' : p.estado === 'PAGADO'));
    const orden = (a: PagoEmpresa, b: PagoEmpresa) => (filtro === 'PAGADOS'
      ? String(b.fecha_pago || '').localeCompare(String(a.fecha_pago || ''))
      : a.fecha_vencimiento.localeCompare(b.fecha_vencimiento));
    return buscarYOrdenar(base, buscar, (p) => [p.concepto, p.proveedor || '', tipoPago(p.tipo).nombre, p.documento || ''], orden);
  }, [pagos, filtro, buscar]);

  const eliminar = async (p: PagoEmpresa) => {
    if (!await confirmar(`¿Eliminar «${p.concepto}» (vence ${fechaCorta(p.fecha_vencimiento)})? No se puede recuperar.`)) return;
    const { error } = await supabase.from('pagos_empresa').delete().eq('id', p.id);
    if (error) { void avisar(`No se pudo eliminar: ${error.message}`); return; }
    await cargar();
    document.getElementById('buscador-pagos')?.focus();
  };

  const tarjeta = (titulo: string, valor: string, clase: string) => (
    <div className={`border-2 px-3 py-1.5 min-w-[104px] ${clase}`}>
      <p className="text-[9px] font-black uppercase tracking-widest whitespace-nowrap">{titulo}</p>
      <p className="text-base font-black leading-tight whitespace-nowrap">{valor}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 sm:gap-6 font-mono" id="seccion-pagos-empresa">
      {/* Cabecera en UNA fila (como Tesorería): título + pestañas | tarjetas + Nuevo pago */}
      <div className="bg-[var(--color-bg)] border-b-2 border-[var(--color-ink)] px-3 sm:px-4 lg:px-6 py-4 flex flex-wrap justify-between items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[var(--color-accent-bg)] border-2 border-[var(--color-accent)] flex items-center justify-center shadow-[4px_4px_0_0_var(--color-accent)] shrink-0">
            <CalendarClock size={20} className="text-[var(--color-accent)]" />
          </div>
          <h1 className="text-xl lg:text-2xl font-black text-[var(--color-ink)] uppercase tracking-widest whitespace-nowrap">Pagos</h1>
          {pestanas && <div className="ml-2">{pestanas}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tarjeta('Vencidos', String(vencidos.length), vencidos.length ? claseNivel.VENCIDO : claseNivel.AL_DIA)}
          {tarjeta('Vencen pronto', String(pronto.length), pronto.length ? claseNivel.PRONTO : claseNivel.AL_DIA)}
          {tarjeta('Por pagar este mes', `S/ ${formatearMonto(totalMes)}`, claseNivel.AL_DIA)}
          <button id="btn-nuevo-pago" type="button" onClick={() => setEditando('nuevo')}
            className="boton-cabecera px-4 h-12 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer rounded-none">
            <Plus size={15} /> Nuevo pago
          </button>
        </div>
      </div>

      <div className="px-3 sm:px-4 lg:px-6 pb-8 flex flex-col gap-4">

      <div className="flex flex-wrap items-stretch gap-2">
        <div className="buscador-sobrio flex-1 min-w-[240px]">
          <div className="buscador-sobrio__icono"><Search size={18} /></div>
          <input id="buscador-pagos" type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)}
            placeholder="BUSCAR PAGO, PROVEEDOR O N° DE RECIBO…" aria-label="Buscar pagos" autoComplete="off" />
        </div>
        <div role="tablist" aria-label="Estado de los pagos" className="pestanas-sobrias flex">
          {(['PENDIENTES', 'PAGADOS', 'TODOS'] as const).map((f) => (
            <button key={f} id={`btn-filtro-pagos-${f.toLowerCase()}`} type="button" role="tab" aria-selected={filtro === f}
              data-activa={filtro === f} onClick={() => setFiltro(f)}
              className="flex items-center justify-center px-4 h-12 text-[11px] font-black uppercase tracking-wider whitespace-nowrap rounded-none cursor-pointer">
              {f === 'PENDIENTES' ? `Por pagar (${pendientes.length})` : f === 'PAGADOS' ? 'Pagados' : 'Todos'}
            </button>
          ))}
        </div>
      </div>

      <div className="tabla-marco flex flex-col">
        <div className="w-full overflow-x-auto custom-scrollbar">
          <div className="md:min-w-[960px]" id="tabla-pagos">
            <div className="tabla-cabecera hidden md:grid grid-cols-12 p-4 items-center">
              <div className="col-span-2">Vence</div>
              <div className="col-span-3">Concepto / a quién</div>
              <div className="col-span-2">Tipo</div>
              <div className="col-span-1 text-right">Monto</div>
              <div className="col-span-2 text-center">Estado</div>
              <div className="col-span-2 text-center">Acciones</div>
            </div>
            {cargando ? (
              <div className="vacio-sobrio"><CalendarClock size={32} />Cargando pagos…</div>
            ) : visibles.length === 0 ? (
              <div className="vacio-sobrio"><CalendarClock size={32} />{filtro === 'PENDIENTES' ? 'No hay pagos por hacer. Registra uno con «Nuevo pago».' : 'No hay pagos con esos datos.'}</div>
            ) : visibles.map((p) => {
              const aviso = avisoDePago(p, hoy);
              const t = tipoPago(p.tipo);
              return (
                <div key={p.id} data-row="true" role="button" tabIndex={0} data-pago={p.id}
                  onClick={() => setEditando(p)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); setEditando(p); } }}
                  title="Enter o clic para ver / editar"
                  className="tabla-fila grid grid-cols-2 md:grid-cols-12 items-center gap-y-1 min-h-[72px] p-3 md:p-4 cursor-pointer">
                  <div className="md:col-span-2">
                    <p className="font-black text-sm text-[var(--color-ink)]">{fechaCorta(p.estado === 'PAGADO' ? p.fecha_pago : p.fecha_vencimiento)}</p>
                    <p className="text-[10px] font-bold text-[var(--color-muted)] uppercase">
                      {p.estado === 'PAGADO' ? `Vencía ${fechaCorta(p.fecha_vencimiento)}` : REPETIR.find((r) => r.id === p.repetir)?.nombre}
                    </p>
                  </div>
                  <div className="md:col-span-3 min-w-0 pr-2">
                    <p className="font-black text-sm uppercase text-[var(--color-ink)] truncate" title={p.concepto}>{p.concepto}</p>
                    <p className="text-[10px] font-bold text-[var(--color-muted)] uppercase truncate">
                      {[p.proveedor, p.documento ? `N° ${p.documento}` : null].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </div>
                  <div className="md:col-span-2 text-xs font-bold uppercase text-[var(--color-ink)]">{t.icono} {t.nombre}</div>
                  <div className="md:col-span-1 md:text-right font-black text-sm text-[var(--color-ink)] whitespace-nowrap">
                    S/ {formatearMonto(Number(p.estado === 'PAGADO' ? (p.monto_pagado ?? p.monto) : p.monto))}
                  </div>
                  <div className="md:col-span-2 md:text-center">
                    <span className={`inline-block border px-2 py-1 text-[10px] font-black uppercase whitespace-nowrap ${claseNivel[aviso.nivel]}`}>{aviso.texto}</span>
                  </div>
                  <div className="col-span-2 md:col-span-2 flex items-center md:justify-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {p.estado === 'PENDIENTE' ? (
                      <button id={`btn-pagar-${p.id}`} type="button" onClick={() => setPagando(p)} title="Marcar como pagado"
                        className="px-2.5 py-1 border-2 border-[var(--color-ink)] bg-[var(--color-ink)] text-white font-black uppercase text-[10px] flex items-center gap-1 cursor-pointer hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] whitespace-nowrap">
                        <CheckCircle2 size={12} /> Pagar
                      </button>
                    ) : (p.archivos || []).length > 0 && (
                      <button id={`btn-comprobante-${p.id}`} type="button" onClick={() => abrirArchivo(p.archivos[0])} title="Ver comprobante"
                        className="px-2.5 py-1 border border-[var(--color-border)] font-bold uppercase text-[10px] flex items-center gap-1 cursor-pointer hover:bg-[var(--color-ink)] hover:text-white whitespace-nowrap">
                        <Receipt size={12} /> Recibo
                      </button>
                    )}
                    <button id={`btn-editar-pago-${p.id}`} type="button" onClick={() => setEditando(p)} title="Editar"
                      className="text-[#94A3B8] hover:text-[var(--color-success)] p-1 cursor-pointer"><Edit2 size={16} /></button>
                    <button id={`btn-eliminar-pago-${p.id}`} type="button" onClick={() => void eliminar(p)} title="Eliminar"
                      className="text-[#94A3B8] hover:text-red-500 p-1 cursor-pointer"><Trash2 size={16} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      </div>

      {editando && (
        <ModalPago pago={editando === 'nuevo' ? null : editando} usuario={empleado?.nombre || ''}
          onClose={() => { setEditando(null); setTimeout(() => document.getElementById('buscador-pagos')?.focus(), 60); }}
          onGuardado={async () => { setEditando(null); await cargar(); }} />
      )}
      {pagando && (
        <ModalMarcarPagado pago={pagando} usuario={empleado?.nombre || ''}
          onClose={() => { const id = pagando.id; setPagando(null); setTimeout(() => (document.getElementById(`btn-pagar-${id}`) || document.getElementById('buscador-pagos'))?.focus(), 60); }}
          onGuardado={async () => { setPagando(null); await cargar(); }} />
      )}
    </div>
  );
};

// ---------------- Nuevo / editar pago ----------------
const ModalPago: React.FC<{ pago: PagoEmpresa | null; usuario: string; onClose: () => void; onGuardado: () => void }> = ({ pago, usuario, onClose, onGuardado }) => {
  useCerrarConEscape(true, onClose);
  const [f, setF] = useState(() => ({
    concepto: pago?.concepto || '',
    tipo: pago?.tipo || 'LUZ',
    proveedor: pago?.proveedor || '',
    monto: pago ? String(pago.monto) : '',
    fecha_vencimiento: pago?.fecha_vencimiento || hoyPeru(),
    repetir: (pago?.repetir || 'MENSUAL') as RepetirPago,
    avisar_dias: String(pago?.avisar_dias ?? 3),
    notas: pago?.notas || '',
  }));
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { const t = setTimeout(() => document.getElementById('input-concepto-pago')?.focus(), 50); return () => clearTimeout(t); }, []);

  const guardar = async () => {
    if (guardando) return;
    if (!f.concepto.trim()) { void avisar('Escribe qué se paga (ej. Luz de la oficina, Préstamo BCP).'); document.getElementById('input-concepto-pago')?.focus(); return; }
    if (!f.fecha_vencimiento) { void avisar('Pon la fecha de vencimiento.'); return; }
    const monto = Number(f.monto || 0);
    if (!Number.isFinite(monto) || monto < 0) { void avisar('El monto no es válido.'); return; }
    const datos = {
      concepto: f.concepto.trim().toUpperCase(), tipo: f.tipo, proveedor: f.proveedor.trim().toUpperCase() || null,
      monto: Math.round(monto * 100) / 100, fecha_vencimiento: f.fecha_vencimiento, repetir: f.repetir,
      avisar_dias: Math.min(60, Math.max(0, Math.trunc(Number(f.avisar_dias || 0)))), notas: f.notas.trim() || null,
      updated_at: new Date().toISOString(),
    };
    setGuardando(true);
    const { error } = pago
      ? await supabase.from('pagos_empresa').update(datos).eq('id', pago.id)
      : await supabase.from('pagos_empresa').insert([{ ...datos, creado_por: usuario || null }]);
    setGuardando(false);
    if (error) { void avisar(`No se pudo guardar: ${error.message}`); return; }
    onGuardado();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 font-mono" role="dialog" aria-modal="true">
      <div id="modal-pago-empresa" className="ventana-sobria bg-[var(--color-surface)] w-full max-w-2xl border-2 border-[var(--color-ink)] flex flex-col max-h-[calc(94dvh/var(--ui-zoom))] overflow-hidden">
        <div className="ventana-cabecera px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="ventana-cabecera__icono"><CalendarClock size={20} /></div>
            <div>
              <h2 className="ventana-cabecera__titulo">{pago ? 'Editar pago' : 'Nuevo pago'}</h2>
              <p className="ventana-cabecera__subtitulo">Saldrá en la Agenda y avisará antes de vencer</p>
            </div>
          </div>
          <button id="btn-cerrar-modal-pago" type="button" onClick={onClose} className="ventana-cerrar" title="Cerrar (Escape)"><X size={18} /></button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="input-concepto-pago" className={etiquetaCls}>Qué se paga *</label>
            <input id="input-concepto-pago" className={campoCls} value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })} placeholder="EJ. LUZ DE LA OFICINA, PRÉSTAMO BCP" />
          </div>
          <div>
            <label htmlFor="select-tipo-pago" className={etiquetaCls}>Tipo</label>
            <select id="select-tipo-pago" className={campoCls} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
              {TIPOS_PAGO.map((t) => <option key={t.id} value={t.id}>{t.icono} {t.nombre}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="input-proveedor-pago" className={etiquetaCls}>A quién se le paga</label>
            <input id="input-proveedor-pago" className={campoCls} value={f.proveedor} onChange={(e) => setF({ ...f, proveedor: e.target.value })} placeholder="EJ. ENEL, SEDAPAL, VERISURE, BCP" />
          </div>
          <div>
            <label htmlFor="input-monto-pago" className={etiquetaCls}>Monto (S/)</label>
            <input id="input-monto-pago" type="number" inputMode="decimal" min={0} step="0.01" className={campoCls} value={f.monto}
              onChange={(e) => setF({ ...f, monto: e.target.value })} onFocus={(e) => e.currentTarget.select()} placeholder="0.00" />
          </div>
          <div>
            <label htmlFor="input-vence-pago" className={etiquetaCls}>Fecha de vencimiento *</label>
            <input id="input-vence-pago" type="date" className={campoCls} value={f.fecha_vencimiento} onChange={(e) => setF({ ...f, fecha_vencimiento: e.target.value })} />
          </div>
          <div>
            <label htmlFor="select-repetir-pago" className={etiquetaCls}>Se repite</label>
            <select id="select-repetir-pago" className={campoCls} value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value as RepetirPago })}>
              {REPETIR.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="input-avisar-pago" className={etiquetaCls}>Avisar cuántos días antes</label>
            <input id="input-avisar-pago" type="number" inputMode="numeric" min={0} max={60} step={1} className={campoCls} value={f.avisar_dias}
              onChange={(e) => setF({ ...f, avisar_dias: e.target.value.replace(/[^\d]/g, '') })} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="input-notas-pago" className={etiquetaCls}>Notas</label>
            <input id="input-notas-pago" className={campoCls} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} placeholder="EJ. N° DE SUMINISTRO, CUENTA, CUOTA 3 DE 12" />
          </div>
        </div>
        <div className="bg-[var(--color-bg)] p-3 sm:p-4 border-t-2 border-[var(--color-ink)] flex justify-end shrink-0">
          <button id="btn-guardar-pago" type="button" onClick={() => void guardar()} aria-disabled={guardando}
            className="px-6 py-2 bg-[var(--color-ink)] text-white font-black uppercase tracking-wider hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer">
            {guardando ? 'Guardando…' : 'Guardar pago'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------------- Marcar pagado ----------------
const ModalMarcarPagado: React.FC<{ pago: PagoEmpresa; usuario: string; onClose: () => void; onGuardado: () => void }> = ({ pago, usuario, onClose, onGuardado }) => {
  useCerrarConEscape(true, onClose);
  const [fecha, setFecha] = useState(hoyPeru());
  const [monto, setMonto] = useState(String(pago.monto));
  const [metodo, setMetodo] = useState('TRANSFERENCIA');
  const [documento, setDocumento] = useState('');
  const [archivos, setArchivos] = useState<ArchivoPago[]>([]);
  const [guardando, setGuardando] = useState(false);
  const archivoRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => document.getElementById('input-monto-pagado')?.focus(), 50); return () => clearTimeout(t); }, []);

  const adjuntar = async (lista: FileList | null) => {
    if (!lista?.length) return;
    try {
      const leidos = await Promise.all(Array.from(lista).map(leerArchivoPago));
      setArchivos((a) => [...a, ...leidos]);
    } catch (e: any) { void avisar(e?.message || 'No se pudo adjuntar el archivo.'); }
  };

  const confirmarPago = async () => {
    if (guardando) return;
    const m = Number(monto || 0);
    if (!Number.isFinite(m) || m < 0) { void avisar('El monto pagado no es válido.'); return; }
    setGuardando(true);
    const { data, error } = await supabase.rpc('fn_marcar_pago_empresa', {
      p_id: pago.id, p_fecha: fecha || null, p_monto: Math.round(m * 100) / 100, p_metodo: metodo,
      p_documento: documento.trim().toUpperCase(), p_archivos: archivos, p_usuario: usuario,
    });
    setGuardando(false);
    if (error) { void avisar(`No se pudo marcar como pagado: ${error.message}`); return; }
    const siguiente = (data as any)?.siguiente_id;
    await avisar(siguiente
      ? `Pago registrado. Como se repite (${REPETIR.find((r) => r.id === pago.repetir)?.nombre.toLowerCase()}), ya quedó creado el siguiente.`
      : 'Pago registrado.');
    onGuardado();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 font-mono" role="dialog" aria-modal="true">
      <div id="modal-marcar-pagado" className="ventana-sobria bg-[var(--color-surface)] w-full max-w-xl border-2 border-[var(--color-ink)] flex flex-col max-h-[calc(94dvh/var(--ui-zoom))] overflow-hidden">
        <div className="ventana-cabecera px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="ventana-cabecera__icono"><CheckCircle2 size={20} /></div>
            <div className="min-w-0">
              <h2 className="ventana-cabecera__titulo truncate">Pagar: {pago.concepto}</h2>
              <p className="ventana-cabecera__subtitulo">Vence {fechaCorta(pago.fecha_vencimiento)} · S/ {formatearMonto(Number(pago.monto))}</p>
            </div>
          </div>
          <button id="btn-cerrar-marcar-pagado" type="button" onClick={onClose} className="ventana-cerrar" title="Cerrar (Escape)"><X size={18} /></button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="input-monto-pagado" className={etiquetaCls}>Monto pagado (S/)</label>
            <input id="input-monto-pagado" type="number" inputMode="decimal" min={0} step="0.01" className={campoCls} value={monto}
              onChange={(e) => setMonto(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div>
            <label htmlFor="input-fecha-pagado" className={etiquetaCls}>Fecha del pago</label>
            <input id="input-fecha-pagado" type="date" className={campoCls} value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div>
            <label htmlFor="select-metodo-pagado" className={etiquetaCls}>Cómo se pagó</label>
            <select id="select-metodo-pagado" className={campoCls} value={metodo} onChange={(e) => setMetodo(e.target.value)}>
              {METODOS_PAGO.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="input-documento-pagado" className={etiquetaCls}>N° de factura / recibo / operación</label>
            <input id="input-documento-pagado" className={campoCls} value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="EJ. F001-12345" />
          </div>
          <div className="sm:col-span-2">
            <span className={etiquetaCls}>Comprobante (foto o PDF)</span>
            <div className="flex flex-wrap items-center gap-2">
              <button id="btn-adjuntar-comprobante" type="button" onClick={() => archivoRef.current?.click()}
                className="px-3 py-2 border-2 border-[var(--color-ink)] font-black uppercase text-[11px] flex items-center gap-1.5 cursor-pointer hover:bg-[var(--color-ink)] hover:text-white">
                <Paperclip size={14} /> Adjuntar
              </button>
              <input ref={archivoRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { void adjuntar(e.target.files); e.target.value = ''; }} />
              {archivos.map((a, i) => (
                <span key={i} className="inline-flex items-center gap-1 border border-[var(--color-border)] px-2 py-1 text-[10px] font-bold uppercase">
                  <FileText size={12} /> {a.nombre}
                  <button type="button" title="Quitar" onClick={() => setArchivos((l) => l.filter((_, j) => j !== i))} className="hover:text-red-600 cursor-pointer"><X size={12} /></button>
                </span>
              ))}
              {archivos.length === 0 && <span className="text-[10px] text-[var(--color-muted)]">Opcional</span>}
            </div>
          </div>
          {pago.repetir !== 'NINGUNO' && (
            <p className="sm:col-span-2 text-[11px] font-bold text-[var(--color-muted)]">
              Este pago se repite ({REPETIR.find((r) => r.id === pago.repetir)?.nombre.toLowerCase()}): al confirmar se crea solo el siguiente.
            </p>
          )}
        </div>
        <div className="bg-[var(--color-bg)] p-3 sm:p-4 border-t-2 border-[var(--color-ink)] flex justify-end shrink-0">
          <button id="btn-confirmar-pagado" type="button" onClick={() => void confirmarPago()} aria-disabled={guardando}
            className="px-6 py-2 bg-[var(--color-ink)] text-white font-black uppercase tracking-wider hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer">
            {guardando ? 'Registrando…' : 'Confirmar pago'}
          </button>
        </div>
      </div>
    </div>
  );
};
