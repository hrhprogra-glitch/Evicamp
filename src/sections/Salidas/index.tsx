import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useCambiosEn } from '../../utils/cambiosDatos';
import { supabase } from '../../db/supabase';
import { HeaderSalidas } from './components/HeaderSalidas';
import { TablaSalidas } from './components/TablaSalidas';
import { ModalNuevaSalida } from './components/ModalNuevaSalida';
import { ModalFusionarSalidas } from './components/ModalFusionarSalidas';
import { ModalDetalleSalida } from './components/ModalDetalleSalida';
import { conNombreClienteNota } from './clienteNota';
import type { Salida, SalidaFusion, TipoSalida, EstadoSalida } from './types';
import { buscarYOrdenar } from '../../utils/busqueda';

interface SalidasProps {
  salidaIdInicial?: number;
  onVolver?: () => void;
}

export const Salidas: React.FC<SalidasProps> = ({ salidaIdInicial, onVolver }) => {
  const [salidas, setSalidas] = useState<Salida[]>([]);
  const [loading, setLoading] = useState(true);

  // Filtros
  const [busqueda, setBusqueda] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<TipoSalida | 'TODOS'>('TODOS');
  const [filtroEstado, setFiltroEstado] = useState<EstadoSalida | 'TODOS'>('TODOS');
  // 221: fecha elegida en la barra; vacío = TODAS (no se oculta ningún día)
  const [filtroFecha, setFiltroFecha] = useState('');

  // Modales
  const [modalNuevoOpen, setModalNuevoOpen] = useState(false);
  // 230: la fusión se abre desde la cabecera, no desde el formulario de Nueva salida.
  const [fusionOpen, setFusionOpen] = useState(false);
  // 230: GENERALES guardados. El ref evita perder el grupo al recargar una sola salida del detalle.
  const [fusiones, setFusiones] = useState<SalidaFusion[]>([]);
  const fusionesRef = useRef<SalidaFusion[]>([]);
  const [fusionInicial, setFusionInicial] = useState<SalidaFusion | null>(null);
  const [salidaParaContinuar, setSalidaParaContinuar] = useState<Salida | null>(null);
  const [salidaSeleccionada, setSalidaSeleccionada] = useState<Salida | null>(null);

  // Paginación
  const [paginaActual, setPaginaActual] = useState(1);
  const ITEMS_POR_PAGINA = 50;

  // 05/12/2026 (dueño): la lista va en ORDEN DE FECHA, con la más reciente arriba.
  // Antes se ordenaba por id: SAL-0071 se guardó con fecha 01/12 y, por tener el id más
  // alto, subía por encima de SAL-0070 (05/12). Si dos salidas tienen la misma fecha,
  // manda la registrada después (id mayor).
  const compararPorFecha = (a: Salida, b: Salida) => {
    const fa = String(a.fecha || '');
    const fb = String(b.fecha || '');
    if (fa !== fb) return fa < fb ? 1 : -1;
    return Number(b.id) - Number(a.id);
  };

  // silencioso = recarga automática (otra PC cambió algo): sin pantalla de «cargando» (10/12/2026)
  const fetchSalidas = async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    const selectBase = `
          *,
          customer:customers(id, name, dni, ruc, telefono, direccion),
          bien:bienes_cliente(id, nombre, tipo, direccion, ubicacion),
          trabajadores:salida_trabajadores(
            id, salida_id, trabajador_id, rol,
            trabajador:trabajadores(id, nombre, cargo, telefono, dni)
          ),
          items:salida_items(*)
        `;
    const selectConDevoluciones = `${selectBase}, devoluciones:salida_devoluciones(*, trabajador:trabajadores(id, nombre))`;
    try {
      let { data, error } = await supabase
        .from('salidas')
        .select(selectConDevoluciones)
        .order('id', { ascending: false });

      // Compatibilidad: si la tabla de devoluciones no existe en alguna BD, reintentar sin ella.
      if (error && /salida_devoluciones|relation|schema cache/i.test(error.message || '')) {
        const retry = await supabase.from('salidas').select(selectBase).order('id', { ascending: false });
        data = retry.data as any;
        error = retry.error as any;
      }

      if (error) throw error;
      // Las notas llevan el nombre escrito en observaciones; el cliente interno solo es una referencia.
      const listaSalidas = ((data as any[]) || []).map(conNombreClienteNota);

      // 230: traer los GENERALES guardados. Si la tabla no existe en alguna BD, la pantalla sigue funcionando.
      const codigosPorId = new Map<number, string>(
        listaSalidas.map((s) => [Number(s.id), String(s.codigo || '')])
      );
      const { data: datosFusion, error: errorFusion } = await supabase
        .from('salida_fusiones')
        .select('id, codigo, created_at, items:salida_fusion_items(salida_id)')
        .order('id', { ascending: false });
      const grupos: SalidaFusion[] = errorFusion
        ? []
        : ((datosFusion as any[]) || []).map((f: any) => {
            const ids = ((f.items as any[]) || []).map((i: any) => Number(i.salida_id));
            return {
              id: Number(f.id),
              codigo: String(f.codigo || ''),
              created_at: f.created_at,
              salida_ids: ids,
              salida_codigos: ids.map((id) => codigosPorId.get(id) || String(id)),
            };
          });
      fusionesRef.current = grupos;
      setFusiones(grupos);
      const conFusion = listaSalidas.map((s) => ({
        ...s,
        fusion: grupos.find((g) => g.salida_ids.includes(Number(s.id))) || null,
      }));
      setSalidas(conFusion);
      // Si el detalle está abierto, se actualiza con lo nuevo (ej. otra PC registró una devolución).
      if (silencioso) setSalidaSeleccionada((prev) => (prev ? conFusion.find((x) => Number(x.id) === Number(prev.id)) || prev : prev));
    } catch (err) {
      console.error('Error cargando salidas:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSalidas();
  }, []);
  // 10/12/2026: lo que otra PC agrega/edita/devuelve aparece solo, sin refrescar (utils/cambiosDatos.ts).
  useCambiosEn(['salidas', 'clientes', 'trabajadores'], () => { void fetchSalidas(true); });

  const salidaInicialAbierta = useRef(false);
  useEffect(() => {
    if (salidaInicialAbierta.current || !salidaIdInicial || loading) return;
    const encontrada = salidas.find((s) => Number(s.id) === Number(salidaIdInicial));
    if (encontrada) {
      setSalidaSeleccionada(encontrada);
      salidaInicialAbierta.current = true;
    }
  }, [salidas, salidaIdInicial, loading]);

  // Autofoco inicial en el buscador de salidas
  useEffect(() => {
    const t = setTimeout(() => {
      document.getElementById('buscador-salidas')?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, []);

  // (24/11/2026) Antes había aquí un listener global que también movía el foco entre filas.
  // La fila ya lo hace en TablaSalidas.tsx y, como el foco cambiaba antes de que este listener
  // recibiera la tecla, bajaba (y subía) DOBLE. Cada control mueve el selector una sola vez:
  // la sub-barra en HeaderSalidas, la paginación en PaginacionSobrio y las filas en TablaSalidas.

  // Filtrado
  const salidasFiltradas = useMemo(() => {
    const camposSalida = (s: Salida) => [
      s.codigo, s.customer?.name, s.customer?.dni, s.customer?.ruc, s.bien?.nombre, s.direccion,
      ...(s.trabajadores || []).map((t) => t.trabajador?.nombre),
      ...(s.items || []).map((it) => it.descripcion),
    ];
    const result = salidas.filter((s) => {
      if (filtroTipo !== 'TODOS' && s.tipo !== filtroTipo) return false;
      if (filtroEstado !== 'TODOS' && s.estado !== filtroEstado) return false;
      if (filtroFecha && String(s.fecha || '').slice(0, 10) !== filtroFecha) return false;
      return true;
    });
    // Puntaje una sola vez por salida (antes se recalculaba en cada comparación: segundos por tecla).
    // El desempate es por fecha: así una salida con fecha pasada no se sube solo por tener id nuevo.
    return buscarYOrdenar(result, busqueda, camposSalida, compararPorFecha);
  }, [salidas, filtroTipo, filtroEstado, filtroFecha, busqueda]);

  // Métricas (cuadros de la cabecera)
  const metricas = useMemo(() => {
    let enProceso = 0;
    let finalizadas = 0;
    let canceladas = 0;

    for (const s of salidas) {
      if (s.estado === 'EN_PROCESO') enProceso++;
      else if (s.estado === 'FINALIZADO') finalizadas++;
      else if (s.estado === 'CANCELADO') canceladas++;
    }

    return {
      total: salidas.length,
      enProceso,
      finalizadas,
      canceladas,
    };
  }, [salidas]);

  // Paginación
  const totalPaginas = Math.ceil(salidasFiltradas.length / ITEMS_POR_PAGINA);
  const salidasPaginadas = useMemo(() => {
    const inicio = (paginaActual - 1) * ITEMS_POR_PAGINA;
    return salidasFiltradas.slice(inicio, inicio + ITEMS_POR_PAGINA);
  }, [salidasFiltradas, paginaActual]);

  const handleNuevaSalida = () => {
    setSalidaParaContinuar(null);
    setModalNuevoOpen(true);
  };

  const handleContinuarSalida = (salida: Salida) => {
    setSalidaParaContinuar(salida);
    setModalNuevoOpen(true);
  };

  // 230: abrir el GENERAL guardado desde la tabla o desde el detalle de una salida.
  const handleVerGeneral = (fusion: SalidaFusion) => {
    setFusionInicial(fusion);
    setFusionOpen(true);
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-6 p-0 w-full font-mono relative">
      <HeaderSalidas
        busqueda={busqueda}
        onBusquedaChange={(val) => {
          setBusqueda(val);
          setPaginaActual(1);
        }}
        filtroTipo={filtroTipo}
        onFiltroTipoChange={(t) => {
          setFiltroTipo(t);
          setPaginaActual(1);
        }}
        filtroEstado={filtroEstado}
        onFiltroEstadoChange={(st) => {
          setFiltroEstado(st);
          setPaginaActual(1);
        }}
        filtroFecha={filtroFecha}
        onFiltroFechaChange={(f) => {
          setFiltroFecha(f);
          setPaginaActual(1);
        }}
        onNuevaSalida={handleNuevaSalida}
        onFusionar={() => { setFusionInicial(null); setFusionOpen(true); }}
        metricas={metricas}
        onVolver={onVolver}
      />

      <div className="flex flex-col gap-4">
        <TablaSalidas
          salidas={salidasPaginadas}
          onVerDetalle={(salida) => setSalidaSeleccionada(salida)}
          onVerGeneral={handleVerGeneral}
          paginaActual={paginaActual}
          totalPaginas={totalPaginas}
          onCambiarPagina={(pag) => setPaginaActual(pag)}
        />
      </div>

      {/* Modal Nueva / Continuar Salida */}
      {modalNuevoOpen && (
        <ModalNuevaSalida
          isOpen={modalNuevoOpen}
          salidaRaiz={salidaParaContinuar}
          onClose={() => {
            setModalNuevoOpen(false);
            setSalidaParaContinuar(null);
          }}
          onSuccess={() => {
            fetchSalidas();
          }}
        />
      )}

      {/* Modal Fusionar Salidas (botón al costado de Nueva salida; el GENERAL es solo vista) */}
      {fusionOpen && (
        <ModalFusionarSalidas
          isOpen={fusionOpen}
          salidas={salidas}
          fusiones={fusiones}
          fusionInicial={fusionInicial}
          onClose={() => { setFusionOpen(false); setFusionInicial(null); }}
          onReload={fetchSalidas}
        />
      )}

      {/* Modal Detalle Salida */}
      {salidaSeleccionada && (
        <ModalDetalleSalida
          salida={salidaSeleccionada}
          isOpen={!!salidaSeleccionada}
          onClose={() => setSalidaSeleccionada(null)}
          onVerGeneral={handleVerGeneral}
          onReload={async () => {
            await fetchSalidas();
            if (salidaSeleccionada) {
              const base = `
                  *,
                  customer:customers(id, name, dni, ruc, telefono, direccion),
                  bien:bienes_cliente(id, nombre, tipo, direccion, ubicacion),
                  trabajadores:salida_trabajadores(
                    id, salida_id, trabajador_id, rol,
                    trabajador:trabajadores(id, nombre, cargo, telefono, dni)
                  ),
                  items:salida_items(*)
                `;
              let { data, error } = await supabase
                .from('salidas')
                .select(`${base}, devoluciones:salida_devoluciones(*, trabajador:trabajadores(id, nombre))`)
                .eq('id', salidaSeleccionada.id)
                .single();
              if (error && /salida_devoluciones|relation|schema cache/i.test(error.message || '')) {
                const retry = await supabase.from('salidas').select(base).eq('id', salidaSeleccionada.id).single();
                data = retry.data as any;
                error = retry.error as any;
              }
              if (data) {
                const actualizada = conNombreClienteNota(data as any);
                setSalidaSeleccionada({
                  ...actualizada,
                  fusion: fusionesRef.current.find((g) => g.salida_ids.includes(Number(actualizada.id))) || null,
                });
              }
            }
          }}
          onContinuar={(salida) => {
            setSalidaSeleccionada(null);
            handleContinuarSalida(salida);
          }}
        />
      )}
    </div>
  );
};

export default Salidas;
