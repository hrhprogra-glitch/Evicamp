// 230 (25/11/2026): «Fusionar salidas» desde la cabecera de Salidas.
// El GENERAL es solo una vista de materiales: NO crea salida nueva ni descuenta stock dos veces.
// Lo que sí se guarda en la base es el GRUPO de salidas (quién está fusionado con quién).
// Al marcar una salida ya fusionada se marca todo su grupo; al desmarcarla se quita solo esa.
// Teclado: las flechas solo mueven el selector; Enter activa el botón y el selector se queda.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Layers, MapPin, Printer, RotateCcw, Search, Unlink, User, X } from 'lucide-react';
import { supabase } from '../../../db/supabase';
import { avisar, confirmar } from '../../../utils/dialogos';
import { useCerrarConEscape } from '../../../utils/useCerrarConEscape';
import { buscarYOrdenar } from '../../../utils/busqueda';
import { conNombreClienteNota, nombreClienteSalida } from '../clienteNota';
import { useEmpresaComprobante } from '../empresa';
import type { Salida, SalidaFusion, SalidaItem } from '../types';
import type { EmpresaComprobante } from '../empresa';
import { VistaPreviaSalida } from './VistaPreviaSalida';
import { ModalDevolucionesSalida, admiteDecimalDevolucion } from './ModalDevolucionesSalida';
import { UnidadMaterial } from './UnidadMaterial';

interface Props {
  isOpen: boolean;
  salidas: Salida[];
  fusiones: SalidaFusion[];
  fusionInicial?: SalidaFusion | null;
  onClose: () => void;
  onReload: () => void;
}

type FilaGeneral = SalidaItem & { salida: Salida; pendiente: number };

const numero = (v: unknown) => Number(v || 0);
const money = (v: unknown) => numero(v).toFixed(2);
const hoy = () => new Date().toISOString().slice(0, 10);

/** Flechas = mover el selector entre [data-nav-fusion]; nunca cambian el valor de un input. */
const moverSelector = (e: React.KeyboardEvent<HTMLDivElement>) => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const actual = (e.target as HTMLElement).dataset?.navFusion;
  if (!actual) return;
  const [fila, col] = actual.split(',').map(Number);
  const todos = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-nav-fusion]'))
    .filter((el) => el.offsetParent !== null && !(el as HTMLButtonElement).disabled)
    .map((el) => {
      const [f, c] = (el.dataset.navFusion || '0,0').split(',').map(Number);
      return { el, f, c };
    });
  if (!todos.length) return;
  let destino: { el: HTMLElement } | undefined;
  if (e.key === 'ArrowRight') destino = todos.filter((x) => x.f === fila && x.c > col).sort((a, b) => a.c - b.c)[0];
  if (e.key === 'ArrowLeft') destino = todos.filter((x) => x.f === fila && x.c < col).sort((a, b) => b.c - a.c)[0];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const otras = todos.filter((x) => (e.key === 'ArrowDown' ? x.f > fila : x.f < fila));
    if (otras.length) {
      const filaDestino = e.key === 'ArrowDown' ? Math.min(...otras.map((x) => x.f)) : Math.max(...otras.map((x) => x.f));
      const enFila = otras.filter((x) => x.f === filaDestino);
      destino = filaDestino === 1000
        ? enFila.sort((a, b) => b.c - a.c)[0]
        : enFila.sort((a, b) => Math.abs(a.c - col) - Math.abs(b.c - a.c) || a.c - b.c)[0];
    }
  }
  if (destino) {
    e.preventDefault();
    e.stopPropagation();
    destino.el.focus();
  }
};

const botonCls = 'h-10 px-3 border-2 border-[var(--color-ink)] font-black uppercase text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 bg-[var(--color-surface)] hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)]';
const campoCls = 'w-full min-h-[40px] p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none';

export const ModalFusionarSalidas: React.FC<Props> = ({ isOpen, salidas, fusiones, fusionInicial, onClose, onReload }) => {
  const [buscar, setBuscar] = useState('');
  const [elegidas, setElegidas] = useState<number[]>([]);
  const [enGeneral, setEnGeneral] = useState(false);
  const [devolver, setDevolver] = useState<Record<number, string>>({});
  const [motivo, setMotivo] = useState('Sobrante de trabajo no utilizado');
  const [fecha, setFecha] = useState(hoy);
  const [trabajador, setTrabajador] = useState('');
  const [trabajadores, setTrabajadores] = useState<any[]>([]);
  const [procesando, setProcesando] = useState(false);
  const [previaOpen, setPreviaOpen] = useState(false);
  const [general, setGeneral] = useState<Salida | null>(null);
  // 230: el grupo guardado se recuerda para que la X también lo actualice en la base.
  const [fusionGuardada, setFusionGuardada] = useState<SalidaFusion | null>(null);
  const [guardando, setGuardando] = useState(false);
  // 10/12/2026: la devolución del GENERAL se hace en su propia ventana (la misma del detalle).
  const [devolucionesOpen, setDevolucionesOpen] = useState(false);
  const [buscarMaterial, setBuscarMaterial] = useState('');
  const empresa: EmpresaComprobante = useEmpresaComprobante();
  const cajaGeneral = useRef<HTMLDivElement>(null);

  useCerrarConEscape(isOpen && !previaOpen && !devolucionesOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setBuscar('');
    const inicialIds = (fusionInicial?.salida_ids || []).map(Number);
    setElegidas(inicialIds);
    setFusionGuardada(fusionInicial || null);
    setEnGeneral(inicialIds.length > 0);
    setDevolver({});
    setFecha(hoy());
    setTrabajador('');
    setBuscarMaterial('');
    setDevolucionesOpen(false);
    let vivo = true;
    supabase.from('trabajadores').select('id, nombre, cargo').order('nombre')
      .then(({ data }: { data: any[] | null }) => { if (vivo) setTrabajadores(data || []); });
    // Si se abre directo en el GENERAL, el selector empieza en su buscador de materiales.
    const t = window.setTimeout(() => document.getElementById(inicialIds.length > 0 ? 'buscador-materiales-general' : 'buscador-fusionar-salidas')?.focus(), 60);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [isOpen, fusionInicial]);

  const lista = useMemo(() => (salidas || []).map(conNombreClienteNota), [salidas]);
  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((s) => [s.codigo, nombreClienteSalida(s, ''), s.bien?.nombre || '']
      .some((v) => String(v || '').toLowerCase().includes(q)));
  }, [lista, buscar]);

  const seleccionadas = useMemo(
    () => lista.filter((s) => elegidas.includes(Number(s.id))),
    [lista, elegidas]
  );

  const filas = useMemo<FilaGeneral[]>(() => seleccionadas.flatMap((salida) =>
    (salida.items || []).map((it) => ({
      ...it,
      salida,
      pendiente: Math.max(0, numero(it.cantidad) - numero(it.cantidad_devuelta)),
    }))), [seleccionadas]);

  const resumen = useMemo(() => {
    const mapa = new Map<string, { descripcion: string; unidad: string; cantidad: number; pendiente: number; costo: number }>();
    filas.forEach((it) => {
      const clave = `${it.descripcion}|${it.unidad}`;
      const actual = mapa.get(clave) || { descripcion: it.descripcion, unidad: it.unidad, cantidad: 0, pendiente: 0, costo: numero(it.costo_unitario) };
      actual.cantidad += numero(it.cantidad);
      actual.pendiente += it.pendiente;
      mapa.set(clave, actual);
    });
    return Array.from(mapa.values()).sort((a, b) => a.descripcion.localeCompare(b.descripcion));
  }, [filas]);

  const totalPendiente = filas.reduce((s, it) => s + it.pendiente * numero(it.costo_unitario), 0);
  const totalPendienteCant = filas.reduce((s, it) => s + it.pendiente, 0);
  const totalElegido = filas.reduce((s, it) => s + Math.min(numero(devolver[Number(it.id)]) || 0, it.pendiente) * numero(it.costo_unitario), 0);

  // Vista del GENERAL (igual que el detalle): materiales filtrados, personal de todas las salidas y devoluciones.
  const filasVista = useMemo(
    () => buscarYOrdenar(filas, buscarMaterial, (it) => [it.descripcion, it.unidad, it.salida.codigo]),
    [filas, buscarMaterial]
  );
  const personalGeneral = useMemo(() => {
    const mapa = new Map<string, { clave: string; nombre: string; salidas: string[] }>();
    seleccionadas.forEach((s) => (s.trabajadores || []).forEach((t) => {
      const clave = String(t.trabajador_id ?? t.trabajador?.nombre ?? '');
      if (!clave) return;
      const actual = mapa.get(clave) || { clave, nombre: t.trabajador?.nombre || clave, salidas: [] };
      if (!actual.salidas.includes(s.codigo)) actual.salidas.push(s.codigo);
      mapa.set(clave, actual);
    }));
    return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [seleccionadas]);
  const devolucionesGeneral = useMemo(() => seleccionadas
    .flatMap((salida) => (salida.devoluciones || []).map((d) => ({
      d, salida, item: (salida.items || []).find((it) => Number(it.id) === Number(d.salida_item_id)),
    })))
    .sort((a, b) => new Date(b.d.fecha || b.d.created_at || 0).getTime() - new Date(a.d.fecha || a.d.created_at || 0).getTime()),
  [seleccionadas]);
  // Lo que recibe la ventana de devolver: cada material con el código de su salida.
  const materialesDevolucion = useMemo(() => filas.map((it) => ({
    id: Number(it.id),
    salidaCodigo: it.salida.codigo,
    product_id: it.product_id,
    descripcion: it.descripcion,
    unidad: it.unidad,
    cantidad: numero(it.cantidad),
    cantidad_devuelta: numero(it.cantidad_devuelta),
    costo_unitario: numero(it.costo_unitario),
  })), [filas]);

  if (!isOpen) return null;

  const abrirDevoluciones = () => {
    setDevolver({});
    setFecha(hoy());
    setTrabajador('');
    setDevolucionesOpen(true);
  };

  // Al elegir una salida ya fusionada se marcan TODAS las de ese general.
  // Al volver a hacer clic, se deselecciona todo el grupo (solo UI, sin desvincular en BD).
  // Desvincular se hace solo con el botón explícito de la fila.
  const alternar = (id: number) => {
    const salida = lista.find((s) => Number(s.id) === Number(id));
    const yaMarcada = elegidas.includes(Number(id));
    if (yaMarcada) {
      if (salida?.fusion) {
        const idGrupo = Number(salida.fusion.id);
        const codigoGrupo = salida.fusion.codigo;
        const idsGrupo = new Set(
          lista
            .filter((s) => s.fusion && (Number(s.fusion.id) === idGrupo || s.fusion.codigo === codigoGrupo))
            .map((s) => Number(s.id))
        );
        setElegidas((prev) => prev.filter((x) => !idsGrupo.has(x)));
        return;
      }
      setElegidas((prev) => prev.filter((x) => x !== Number(id)));
      return;
    }
    if (salida?.fusion) {
      const idGrupo = Number(salida.fusion.id);
      const codigoGrupo = salida.fusion.codigo;
      const idsGrupo = lista
        .filter((s) => s.fusion && (Number(s.fusion.id) === idGrupo || s.fusion.codigo === codigoGrupo))
        .map((s) => Number(s.id));
      setElegidas((prev) => Array.from(new Set([...prev, ...idsGrupo])));
      setFusionGuardada(salida.fusion);
      return;
    }
    setElegidas((prev) => [...prev, Number(id)]);
  };

  // Quita UNA salida del grupo guardado (no borra ni edita la salida real ni su stock).
  // Si el grupo se queda con una sola, la propia base borra el general y la salida queda normal.
  const desvincular = async (id: number, fusion?: SalidaFusion | null) => {
    const salida = lista.find((s) => Number(s.id) === Number(id));
    const grupo = fusion || fusionGuardada || salida?.fusion;
    const restantes = elegidas.filter((x) => x !== Number(id));
    if (grupo) {
      setProcesando(true);
      try {
        const { data, error } = await supabase.rpc('fn_desvincular_salida_fusion', {
          p_fusion_id: Number(grupo.id),
          p_salida_id: Number(id),
        });
        if (error) throw error;
        const res = data as any;
        const borrado = !!res?.general_borrado || Number(res?.quedan ?? 2) < 2;
        setFusionGuardada(borrado ? null : {
          ...grupo,
          salida_ids: restantes.filter((x) => (grupo.salida_ids || []).map(Number).includes(x)),
          salida_codigos: restantes
            .map((x) => lista.find((s) => Number(s.id) === x)?.codigo || '')
            .filter(Boolean),
        });
      } catch (err: any) {
        avisar(err.message || 'No se pudo desvincular la salida del general');
        setProcesando(false);
        return;
      }
      setProcesando(false);
      onReload();
    } else {
      setFusionGuardada(null);
    }
    const ids = new Set((salida?.items || []).map((it) => Number(it.id)));
    setDevolver((prev) => Object.fromEntries(Object.entries(prev).filter(([clave]) => !ids.has(Number(clave)))));
    setElegidas(restantes);
    if (!restantes.length) setEnGeneral(false);
  };

  // Guardar el GENERAL (solo el grupo; no crea salida nueva ni descuenta stock dos veces).
  const guardarFusion = async () => {
    if (guardando) return;
    if (elegidas.length < 2) {
      avisar('Elige al menos dos salidas para guardar el general.');
      return;
    }
    setGuardando(true);
    try {
      const { data, error } = await supabase.rpc('fn_guardar_fusion_salidas', {
        p_salida_ids: elegidas.map(Number),
        p_usuario: 'Sistema',
      });
      if (error) throw error;
      const res = data as any;
      const codigo = String(res?.codigo || fusionGuardada?.codigo || '');
      setFusionGuardada({
        id: Number(res?.fusion_id || fusionGuardada?.id || 0),
        codigo,
        created_at: fusionGuardada?.created_at,
        salida_ids: elegidas.map(Number),
        salida_codigos: seleccionadas.map((s) => s.codigo),
      });
      avisar(`General guardado como ${codigo}. Ya aparece en la tabla y en el detalle de cada salida.`);
      onReload();
    } catch (err: any) {
      avisar(err.message || 'No se pudo guardar el general');
    } finally {
      setGuardando(false);
    }
  };

  const devolverTodo = async () => {
    if (procesando) return;
    // 30/11/2026: igual que en el detalle, los materiales por unidad no aceptan decimales
    // (10/12/2026: salvo que lo pendiente ya sea una fracción, como en el detalle).
    const decimalEnUnidad = filas.find((it) => {
      const cant = Math.min(numero(devolver[Number(it.id)]), it.pendiente);
      return cant > 0 && !admiteDecimalDevolucion(it.unidad, it.pendiente) && !Number.isInteger(cant);
    });
    if (decimalEnUnidad) {
      avisar(`«${decimalEnUnidad.descripcion}» se devuelve por unidad: escribe un número entero (sin decimales).`);
      return;
    }
    const grupos = new Map<Salida, { item_id: number; cantidad: number }[]>();
    filas.forEach((it) => {
      const cant = Math.min(numero(devolver[Number(it.id)]), it.pendiente);
      if (cant > 0) {
        const listaGrupo = grupos.get(it.salida) || [];
        listaGrupo.push({ item_id: Number(it.id), cantidad: cant });
        grupos.set(it.salida, listaGrupo);
      }
    });
    if (grupos.size === 0) {
      avisar('Escribe la cantidad que quieres devolver');
      return;
    }
    const n = Array.from(grupos.values()).reduce((s, g) => s + g.length, 0);
    const seguro = await confirmar(
      `Devolver ${n} material(es) de ${grupos.size} salida(s) por S/ ${money(totalElegido)}. El stock volverá al almacén. ¿Continuar?`
    );
    if (!seguro) return;
    setProcesando(true);
    try {
      const fechaIso = fecha.trim() ? new Date(`${fecha}T12:00:00`).toISOString() : null;
      for (const [salida, devoluciones] of grupos) {
        const { error } = await supabase.rpc('fn_registrar_devoluciones_lote', {
          p_salida_id: salida.id,
          p_devoluciones: devoluciones,
          p_motivo: motivo.trim() || 'Sobrante no utilizado',
          p_usuario: salida.usuario || 'Sistema',
          p_fecha: fechaIso,
          p_trabajador_id: trabajador ? Number(trabajador) : null,
        });
        if (error) throw error;
      }
      avisar('Devolución registrada. El stock volvió al almacén.');
      // 10/12/2026: se cierra solo la ventana de devolver; el GENERAL queda abierto y se actualiza.
      setDevolucionesOpen(false);
      setDevolver({});
      onReload();
    } catch (err: any) {
      avisar(err.message || 'No se pudo registrar la devolución');
    } finally {
      setProcesando(false);
    }
  };

  const imprimirGeneral = () => {
    const codigos = seleccionadas.map((s) => s.codigo).join(', ');
    const general: Salida = {
      id: 0,
      codigo: 'GENERAL',
      tipo: 'SERVICIO',
      customer_id: 0,
      customer: null,
      bien_id: null,
      bien: null,
      direccion: '',
      ubicacion: '',
      fecha: new Date().toISOString(),
      estado: 'EN_PROCESO',
      observaciones: `${fusionGuardada ? `GENERAL ${fusionGuardada.codigo}. ` : ''}GENERAL de ${seleccionadas.length} salida(s): ${codigos}. Pendiente por devolver: S/ ${money(totalPendiente)}`,
      usuario: '',
      created_at: new Date().toISOString(),
      items: filas.map((it) => ({
        id: Number(it.id), salida_id: Number(it.salida?.id || 0), product_id: it.product_id,
        batch_id: it.batch_id, descripcion: it.descripcion, unidad: it.unidad,
        cantidad: numero(it.cantidad), cantidad_devuelta: numero(it.cantidad_devuelta),
        costo_unitario: numero(it.costo_unitario), es_externo: !!it.es_externo,
      })),
    };
    setGeneral(general);
    setPreviaOpen(true);
  };

  return (
    <>
      <div className="fixed inset-0 z-[55] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 font-mono">
        <div
          id="modal-fusionar-salidas-container"
          onKeyDown={moverSelector}
          className="ventana-sobria bg-[var(--color-surface)] w-full max-w-6xl border-2 border-[var(--color-ink)] flex flex-col max-h-[calc(94dvh/var(--ui-zoom))] sm:max-h-[calc(90dvh/var(--ui-zoom))] overflow-hidden"
        >
          <div style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties} className="ventana-cabecera px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="ventana-cabecera__icono"><Layers size={20} /></div>
              <div>
                <h2 className="ventana-cabecera__titulo">{enGeneral ? 'General de salidas' : 'Fusionar salidas'}</h2>
                <p className="ventana-cabecera__subtitulo">
                  {enGeneral
                    ? `${fusionGuardada ? `GENERAL ${fusionGuardada.codigo} · ` : ''}${seleccionadas.length} salida(s) · ${filas.length} material(es) · solo vista, sin crear salida`
                    : 'Elige salidas para fusionar · marcar una ya fusionada marca todo su grupo · para quitar una fusionada usa Desvincular'}
                </p>
              </div>
            </div>
            <button
              id="btn-cerrar-fusionar-salidas"
              type="button"
              onClick={onClose}
              data-nav-fusion="-1,0"
              className="ventana-cerrar"
              title="Cerrar (Escape)"
            ><X size={18} /></button>
          </div>

          {!enGeneral ? (
            <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 font-mono text-xs space-y-3">
              {fusiones.length > 0 && (
                <div id="lista-generales-guardados">
                  <p className="font-black uppercase mb-1">Generales guardados · vuelve a abrir uno</p>
                  <div className="flex flex-wrap gap-2">
                    {fusiones.map((f) => (
                      <button
                        key={f.id}
                        id={`btn-abrir-fusion-general-${f.id}`}
                        type="button"
                        onClick={() => { setElegidas(f.salida_ids); setFusionGuardada(f); setEnGeneral(true); setDevolver({}); window.setTimeout(() => document.getElementById('buscador-materiales-general')?.focus(), 60); }}
                        data-nav-fusion={`2000,${f.id}`}
                        className="px-2.5 py-1 border-2 border-indigo-700 text-indigo-800 font-black uppercase text-[10px] flex items-center gap-1.5 cursor-pointer hover:bg-indigo-700 hover:text-white"
                      >
                        <Layers size={13} /> {f.codigo} · {f.salida_ids.length} salida(s)
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Search size={16} />
                <input
                  id="buscador-fusionar-salidas"
                  value={buscar}
                  onChange={(e) => setBuscar(e.target.value)}
                  placeholder="Buscar por código, cliente o bien"
                  data-nav-fusion="0,0"
                  className={campoCls}
                />
                <span className="shrink-0 font-black">{elegidas.length} elegida(s)</span>
              </div>
              <div id="lista-fusionar-salidas" className="border-2 border-[var(--color-ink)] overflow-y-auto custom-scrollbar max-h-[46vh]">
                <table className="w-full text-left">
                  <thead className="bg-[var(--color-ink)] text-white font-black uppercase text-[10px] tracking-widest sticky top-0">
                    <tr>
                      <th className="p-2 w-10"></th>
                      <th className="p-2">Salida</th>
                      <th className="p-2">Cliente / nota</th>
                      <th className="p-2">General / bien</th>
                      <th className="p-2">Fecha</th>
                      <th className="p-2">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]" data-row="true">
                    {filtradas.map((s, idx) => {
                      const marcada = elegidas.includes(Number(s.id));
                      return (
                        <tr
                          key={s.id}
                          data-fila-fusion={s.id}
                          onClick={() => alternar(Number(s.id))}
                          title={marcada && s.fusion ? 'Salida fusionada: usa el botón Desvincular para quitarla del general' : 'Haga clic en la fila para elegir o quitar esta salida'}
                          className={`${marcada ? 'bg-[var(--color-accent)]/20' : ''} cursor-pointer`}
                        >
                          <td className="p-2">
                            <button
                              id={`btn-fusion-elegir-${s.id}`}
                              type="button"
                              onClick={(e) => { e.stopPropagation(); alternar(Number(s.id)); }}
                              aria-pressed={marcada}
                              data-nav-fusion={`${idx + 1},0`}
                              className="w-8 h-8 border-2 border-[var(--color-ink)] flex items-center justify-center cursor-pointer"
                              title={marcada ? 'Quitar salida' : 'Agregar salida'}
                            >{marcada ? <Check size={16} /> : null}</button>
                          </td>
                          <td className="p-2 font-black">
                            {s.codigo}
                            {s.fusion && (
                              <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                                <span
                                  id={`badge-fusion-lista-${s.id}`}
                                  data-fusion-codigo-lista={s.fusion.codigo}
                                  title={`Ya está en el general ${s.fusion.codigo}`}
                                  className="bg-indigo-100 text-indigo-800 border border-indigo-300 px-1.5 py-0.5 text-[9px] font-black uppercase w-fit"
                                >Fusionada · {s.fusion.codigo}</span>
                                {marcada && (
                                  <button
                                    id={`btn-desvincular-fusion-${s.id}`}
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); void desvincular(Number(s.id), s.fusion); }}
                                    title={`Desvincular ${s.codigo} del general ${s.fusion.codigo}`}
                                    className="h-6 px-1.5 border border-rose-700 bg-rose-50 text-rose-800 font-black uppercase text-[9px] flex items-center gap-1 cursor-pointer hover:bg-rose-700 hover:text-white"
                                  ><Unlink size={11} /> Desvincular</button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-2 uppercase">{nombreClienteSalida(s, 'NO REGISTRADO')}</td>
                          <td className="p-2 uppercase">{s.bien?.nombre || 'General'}</td>
                          <td className="p-2">{s.fecha ? String(s.fecha).slice(0, 10) : '-'}</td>
                          <td className="p-2 font-bold">{s.estado}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filtradas.length === 0 && <p className="p-4 text-center text-[var(--color-muted)]">No hay salidas con ese nombre</p>}
              </div>
            </div>
          ) : (
            // 10/12/2026 (dueño): el GENERAL se ve IGUAL que el detalle de una salida (datos arriba, personal,
            // materiales de solo lectura, devoluciones abajo) y la devolución se hace en SU PROPIA ventana
            // (la misma del detalle), no con todos los campos apretados en una sola pantalla.
            <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 font-mono text-xs space-y-4">
              <div id="inicio-general-fusion" className="border-2 border-[var(--color-border)] bg-[var(--color-bg)] p-3">
                <p className="font-black uppercase text-[var(--color-ink)] mb-2 flex items-center gap-2">
                  <Layers size={14} /> Salidas en este general
                  <span className="text-[10px] font-bold text-[var(--color-muted)] normal-case">La X la quita del general (no borra la salida)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {seleccionadas.map((s, idx) => (
                    <div key={s.id} className="flex items-center gap-2 border-2 border-[var(--color-border)] bg-[var(--color-surface)] p-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <p className="font-black whitespace-nowrap">{s.codigo} <span className="font-bold text-[var(--color-muted)]">· {s.fecha ? String(s.fecha).slice(0, 10) : '-'}</span></p>
                        <p className="uppercase font-bold truncate" title={nombreClienteSalida(s, 'NO REGISTRADO')}>{nombreClienteSalida(s, 'NO REGISTRADO')}</p>
                        <p className="text-[10px] font-black uppercase text-[var(--color-muted)]">{s.estado === 'FINALIZADO' ? 'Finalizado' : s.estado === 'CANCELADO' ? 'Cancelado' : 'En proceso'}</p>
                      </div>
                      <button
                        id={`btn-desvincular-salida-${s.id}`}
                        type="button"
                        onClick={() => void desvincular(Number(s.id))}
                        title={`Desvincular ${s.codigo} del general`}
                        aria-label={`Desvincular ${s.codigo} del general`}
                        data-nav-fusion={`0,${idx}`}
                        className="w-7 h-7 shrink-0 border-2 border-[var(--color-ink)] flex items-center justify-center cursor-pointer hover:bg-[var(--color-danger)] hover:text-white"
                      ><X size={14} /></button>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                    <p className="text-[10px] font-black uppercase text-[var(--color-muted)]">Salidas</p>
                    <p className="font-black text-sm">{seleccionadas.length}</p>
                  </div>
                  <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                    <p className="text-[10px] font-black uppercase text-[var(--color-muted)]">Materiales</p>
                    <p className="font-black text-sm">{filas.length}</p>
                  </div>
                  <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                    <p className="text-[10px] font-black uppercase text-[var(--color-muted)]">Pendiente por devolver</p>
                    <p id="total-fusion" data-total-fusion={money(totalPendiente)} className="font-black text-sm text-amber-700">S/ {money(totalPendiente)}</p>
                  </div>
                </div>
              </div>

              <div>
                <p className="font-black uppercase text-[var(--color-ink)] mb-1 flex items-center gap-2">
                  <User size={14} /> Personal técnico
                </p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {personalGeneral.length === 0 && <p className="text-[var(--color-muted)] italic">Sin personal registrado</p>}
                  {personalGeneral.map((p) => (
                    <div key={p.clave} className="flex gap-2 border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                      <span className="font-black uppercase">{p.nombre}</span>
                      <span className="text-[var(--color-muted)]">· {p.salidas.join(', ')}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="font-black uppercase text-[var(--color-ink)] mb-1 flex items-center gap-2">
                  <MapPin size={14} /> Materiales y repuestos
                </p>
                <div className="buscador-sobrio mb-2">
                  <div className="buscador-sobrio__icono"><Search size={16} /></div>
                  <input
                    id="buscador-materiales-general"
                    type="search"
                    value={buscarMaterial}
                    onChange={(e) => setBuscarMaterial(e.target.value)}
                    placeholder="Buscar material o salida"
                    aria-label="Buscar material o salida"
                    data-nav-fusion="1,0"
                  />
                </div>
                <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--color-ink)] text-white font-black uppercase">
                      <tr>
                        <th className="p-2 w-24">Salida</th>
                        <th className="p-2">Descripción</th>
                        <th className="p-2 w-20 text-center">Unidad</th>
                        <th className="p-2 w-20 text-right">Cantidad</th>
                        <th className="p-2 w-20 text-right">Devuelto</th>
                        <th className="p-2 w-20 text-right">Pendiente</th>
                        <th className="p-2 w-24 text-right">Costo unit.</th>
                        <th className="p-2 w-24 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]" data-fusion-filas="true">
                      {filasVista.length === 0 && (
                        <tr><td colSpan={8} className="p-4 text-center text-[var(--color-muted)]">
                          {buscarMaterial ? 'No hay materiales que coincidan con la búsqueda' : 'No hay materiales registrados'}
                        </td></tr>
                      )}
                      {filasVista.map((it) => (
                        <tr key={`${it.salida.id}-${it.id}`} className="hover:bg-black/5">
                          <td className="p-2 font-black whitespace-nowrap">{it.salida.codigo}</td>
                          <td className="p-2 font-bold uppercase">
                            {it.descripcion}
                            {it.es_externo && <span className="ml-2 text-[9px] text-amber-700 font-black">EXTERNO</span>}
                          </td>
                          <td className="p-2 text-center"><UnidadMaterial unidad={it.unidad} /></td>
                          <td className="p-2 text-right font-bold">{numero(it.cantidad)}</td>
                          <td className="p-2 text-right font-bold text-amber-700">{numero(it.cantidad_devuelta) || '-'}</td>
                          <td className="p-2 text-right font-bold">{it.pendiente}</td>
                          <td className="p-2 text-right">S/ {money(it.costo_unitario)}</td>
                          <td className="p-2 text-right font-black">S/ {money(it.pendiente * numero(it.costo_unitario))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <p className="font-black uppercase text-[var(--color-ink)] mb-1">Total por material (todas las salidas juntas)</p>
                <div className="border-2 border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto custom-scrollbar">
                  <table id="tabla-resumen-fusion" className="w-full text-left text-[11px]" data-fusion-resumen="true">
                    <thead className="bg-[var(--color-bg)] text-[var(--color-ink)] font-black uppercase">
                      <tr><th className="p-2">Material</th><th className="p-2 w-20 text-center">Unidad</th><th className="p-2 w-28 text-right">Cantidad total</th><th className="p-2 w-24 text-right">Pendiente</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {resumen.map((r) => (
                        <tr key={`${r.descripcion}|${r.unidad}`}>
                          <td className="p-2 font-bold uppercase">{r.descripcion}</td>
                          <td className="p-2 text-center"><UnidadMaterial unidad={r.unidad} /></td>
                          <td className="p-2 text-right font-black">{r.cantidad}</td>
                          <td className="p-2 text-right font-black text-amber-700">{r.pendiente}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
                  <p className="font-black uppercase text-[var(--color-ink)] flex items-center gap-2">
                    <RotateCcw size={14} /> Devoluciones
                  </p>
                  <button
                    id="btn-fusion-abrir-devoluciones"
                    type="button"
                    disabled={procesando || totalPendienteCant <= 0}
                    onClick={abrirDevoluciones}
                    data-nav-fusion="2,0"
                    className="px-3 py-1 border-2 border-[var(--color-ink)] font-black uppercase text-xs cursor-pointer hover:bg-[var(--color-ink)] hover:text-white disabled:opacity-40"
                  >Devolver materiales</button>
                </div>
                {devolucionesGeneral.length > 0 ? (
                  <div className="border border-[var(--color-border)] overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[var(--color-bg)] text-[var(--color-ink)] font-black uppercase">
                        <tr>
                          <th className="p-1">Fecha</th><th className="p-1">Salida</th><th className="p-1">Material</th>
                          <th className="p-1 text-right">Cantidad</th><th className="p-1">Trabajador</th><th className="p-1">Motivo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border)]">
                        {devolucionesGeneral.map(({ d, salida, item }) => (
                          <tr key={`${salida.id}-${d.id}`}>
                            <td className="p-1 whitespace-nowrap">{d.fecha ? new Date(d.fecha).toLocaleString('es-PE') : '-'}</td>
                            <td className="p-1 font-black whitespace-nowrap">{salida.codigo}</td>
                            <td className="p-1 font-bold uppercase">{item?.descripcion || `Item #${d.salida_item_id}`}</td>
                            <td className="p-1 text-right font-black text-amber-700">{d.cantidad} <UnidadMaterial unidad={item?.unidad} /></td>
                            <td className="p-1 uppercase">{d.trabajador?.nombre || trabajadores.find((t) => String(t.id) === String(d.trabajador_id))?.nombre || '—'}</td>
                            <td className="p-1 uppercase">{d.motivo || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-[var(--color-muted)] italic">Todavía no hay devoluciones en estas salidas.</p>
                )}
              </div>
            </div>
          )}

          <div className="bg-[var(--color-bg)] p-3 sm:p-4 border-t-2 border-[var(--color-ink)] flex flex-nowrap items-center gap-1.5 sm:gap-2 overflow-x-auto custom-scrollbar shrink-0">
            <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
              {!enGeneral ? (
                <button
                  id="btn-fusion-ejecutar"
                  type="button"
                  disabled={guardando || elegidas.length === 0}
                  onClick={() => void guardarFusion()}
                  data-nav-fusion="1000,2"
                  className="h-10 px-3 bg-indigo-800 text-white font-black uppercase text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                ><Layers size={16} className="hidden sm:block" /> Fusionar</button>
              ) : (
                <>
                  <button id="btn-fusion-volver" type="button" onClick={() => setEnGeneral(false)} data-nav-fusion="1000,4" className={botonCls}>
                    <ArrowLeft size={16} className="hidden sm:block" /> Volver
                  </button>
                  <button id="btn-fusion-imprimir-general" type="button" onClick={imprimirGeneral} data-nav-fusion="1000,3" className={botonCls}>
                    <Printer size={16} className="hidden sm:block" /> Imprimir general
                  </button>
                  <button
                    id="btn-fusion-guardar"
                    type="button"
                    disabled={guardando || elegidas.length < 2}
                    onClick={() => void guardarFusion()}
                    data-nav-fusion="1000,5"
                    className="h-10 px-3 bg-indigo-800 text-white font-black uppercase text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                  ><Check size={16} className="hidden sm:block" /> {fusionGuardada ? 'Actualizar fusión' : 'Guardar fusión'}</button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 10/12/2026: devolver del GENERAL en su propia ventana, igual que el detalle de una salida. */}
      {devolucionesOpen && (
        <ModalDevolucionesSalida
          isOpen={devolucionesOpen}
          codigo={`General ${fusionGuardada?.codigo || ''}`.trim()}
          materiales={materialesDevolucion}
          devolver={devolver}
          setDevolver={setDevolver}
          motivoDev={motivo}
          setMotivoDev={setMotivo}
          fechaDev={fecha}
          setFechaDev={setFecha}
          trabajadorDev={trabajador}
          setTrabajadorDev={setTrabajador}
          trabajadoresCatalogo={trabajadores}
          procesando={procesando}
          onConfirmar={() => void devolverTodo()}
          onClose={() => setDevolucionesOpen(false)}
        />
      )}

      {previaOpen && general && (
        <VistaPreviaSalida
          salida={general}
          empresa={empresa}
          onCerrar={() => setPreviaOpen(false)}
        />
      )}
    </>
  );
};
