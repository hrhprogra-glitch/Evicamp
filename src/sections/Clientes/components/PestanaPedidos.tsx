import React, { useState, useEffect, useMemo } from 'react';
import { useCambiosEn } from '../../../utils/cambiosDatos';
import { Package, Search, Printer, MessageCircle, CheckCircle2, X, Calendar, Clock, AlertCircle, AlertTriangle, ArrowUpDown, DollarSign } from 'lucide-react';
import { supabase } from '../../../db/supabase';
import type { PedidoCliente, DetallePedido } from '../types';
import { traerTodo } from '../../../utils/traerTodo';
import { coincideBusqueda } from '../../../utils/busqueda';
import { useEmpleado } from '../../../utils/permisos';
import { formatearMonto } from '../../../utils/formato';
import { PaginacionSobrio } from '../../../components/PaginacionSobrio';

interface PestanaPedidosProps {
  reloadTrigger?: number;
}

export const PestanaPedidos: React.FC<PestanaPedidosProps> = ({ reloadTrigger }) => {
  const empleado = useEmpleado();
  const [pedidos, setPedidos] = useState<PedidoCliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'TODOS' | 'PENDIENTE' | 'ENTREGADO' | 'CANCELADO'>('TODOS');
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState<PedidoCliente | null>(null);
  const [detallesModal, setDetallesModal] = useState<DetallePedido[]>([]);
  const [cargandoDetalles, setCargandoDetalles] = useState(false);
  const [modalEntregaAbierto, setModalEntregaAbierto] = useState(false);
  const [metodoCobroSaldo, setMetodoCobroSaldo] = useState<'EFECTIVO' | 'YAPE' | 'TARJETA'>('EFECTIVO');
  const [procesandoAccion, setProcesandoAccion] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Paginación de pedidos/encargos (franja siempre visible, igual a Inventario).
  const [pagPedidos, setPagPedidos] = useState(1);

  const cargarPedidos = async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    try {
      const { data, error } = await traerTodo(() =>
        supabase
          .from('pedidos_clientes')
          .select('*')
          .order('id', { ascending: false })
      );

      if (error) throw error;

      if (data) {
        setPedidos(data.map((p: any) => ({
          id: p.id,
          numero: p.numero,
          cliente_id: p.cliente_id,
          cliente_nombre: p.cliente_nombre,
          cliente_documento: p.cliente_documento,
          cliente_telefono: p.cliente_telefono,
          fecha_entrega: p.fecha_entrega,
          estado: p.estado,
          total: Number(p.total) || 0,
          adelanto: Number(p.adelanto) || 0,
          saldo_pendiente: Number(p.saldo_pendiente) || 0,
          metodo_adelanto: p.metodo_adelanto,
          observaciones: p.observaciones,
          sale_id: p.sale_id,
          vendedor: p.vendedor
        })));
      }
    } catch (err) {
      console.error('Error cargando pedidos:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    cargarPedidos();
  }, [reloadTrigger]);
  // 10/12/2026: lo que otra PC cambia aparece solo, sin refrescar (utils/cambiosDatos.ts).
  useCambiosEn(['encargos'], () => { void cargarPedidos(true); });

  const pedidosFiltrados = useMemo(() => {
    return pedidos.filter((p) => {
      const coincideTexto = coincideBusqueda([p.numero, p.cliente_nombre, p.cliente_documento, p.cliente_telefono], search);
      const coincideEst = filtroEstado === 'TODOS' || p.estado === filtroEstado;
      return coincideTexto && coincideEst;
    });
  }, [pedidos, search, filtroEstado]);

  const PEDIDOS_POR_PAGINA = 50;
  const totalPagPedidos = Math.max(1, Math.ceil(pedidosFiltrados.length / PEDIDOS_POR_PAGINA));
  const pedidosPaginados = pedidosFiltrados.slice((pagPedidos - 1) * PEDIDOS_POR_PAGINA, pagPedidos * PEDIDOS_POR_PAGINA);

  useEffect(() => {
    setSelectedIndex(0);
    setPagPedidos(1);
  }, [search, filtroEstado]);

  const cerrarDetallePedido = () => {
    setPedidoSeleccionado(null);
    setModalEntregaAbierto(false);
    setTimeout(() => {
      const fila = document.getElementById(`ped-row-${selectedIndex}`) || document.getElementById('ped-row-0');
      if (fila) {
        fila.focus();
        fila.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        document.getElementById('buscador-pedidos')?.focus();
      }
    }, 60);
  };

  const abrirDetalle = async (ped: PedidoCliente, index?: number) => {
    if (typeof index === 'number') setSelectedIndex(index);
    setPedidoSeleccionado(ped);
    setCargandoDetalles(true);
    try {
      const { data, error } = await supabase
        .from('pedido_detalles')
        .select('*')
        .eq('pedido_id', ped.id)
        .order('id');

      if (!error && data) {
        setDetallesModal(data.map((d: any) => ({
          id: d.id,
          pedido_id: d.pedido_id,
          product_id: d.product_id,
          product_name: d.product_name,
          quantity: Number(d.quantity),
          price: Number(d.price),
          subtotal: Number(d.subtotal),
          es_mayorista: d.es_mayorista
        })));
      }
    } catch (err) {
      console.error('Error cargando detalles del pedido:', err);
    } finally {
      setCargandoDetalles(false);
    }
  };

  const ESTADOS_PED = ['TODOS', 'PENDIENTE', 'ENTREGADO', 'CANCELADO'] as const;

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (pedidosPaginados.length > 0) {
        const targetIdx = Math.min(selectedIndex, pedidosPaginados.length - 1);
        const row = document.getElementById(`ped-row-${targetIdx}`) || document.getElementById('ped-row-0');
        row?.focus();
        row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } else if (e.key === 'ArrowRight') {
      const input = e.currentTarget;
      if (input.selectionStart === input.value.length) {
        e.preventDefault();
        if (search) {
          document.getElementById('btn-borrar-buscador-pedidos')?.focus();
        } else {
          document.getElementById(`btn-filtro-ped-${filtroEstado}`)?.focus();
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (pedidosPaginados.length > 0) {
        const targetIdx = Math.min(selectedIndex, pedidosPaginados.length - 1);
        const row = document.getElementById(`ped-row-${targetIdx}`) || document.getElementById('ped-row-0');
        row?.focus();
        row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  const handleFiltroKeyDown = (e: React.KeyboardEvent, index: number, est: typeof ESTADOS_PED[number]) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (index === 0) {
        if (search) {
          document.getElementById('btn-borrar-buscador-pedidos')?.focus();
        } else {
          document.getElementById('buscador-pedidos')?.focus();
        }
      } else {
        document.getElementById(`btn-filtro-ped-${ESTADOS_PED[index - 1]}`)?.focus();
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (index < ESTADOS_PED.length - 1) {
        document.getElementById(`btn-filtro-ped-${ESTADOS_PED[index + 1]}`)?.focus();
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (pedidosPaginados.length > 0) {
        const targetIdx = Math.min(selectedIndex, pedidosPaginados.length - 1);
        const row = document.getElementById(`ped-row-${targetIdx}`) || document.getElementById('ped-row-0');
        row?.focus();
        row?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      document.getElementById('tab-encargos-pedidos')?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setFiltroEstado(est);
    }
  };

  const handleRowKeyDown = (e: React.KeyboardEvent, idx: number, ped: PedidoCliente) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (idx < pedidosPaginados.length - 1) {
        setSelectedIndex(idx + 1);
        const next = document.getElementById(`ped-row-${idx + 1}`);
        next?.focus();
        next?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        document.getElementById('btn-pag-bottom-pedidos-clientes-ant')?.focus();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (idx > 0) {
        setSelectedIndex(idx - 1);
        const prev = document.getElementById(`ped-row-${idx - 1}`);
        prev?.focus();
        prev?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        document.getElementById('btn-pag-pedidos-clientes-sig')?.focus();
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const btn = document.getElementById(`btn-detalle-ped-${idx}`);
      btn?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      document.getElementById(`btn-filtro-ped-${filtroEstado}`)?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      abrirDetalle(ped, idx);
    }
  };

  const handleBtnDetalleKeyDown = (e: React.KeyboardEvent, idx: number, ped: PedidoCliente) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      document.getElementById(`ped-row-${idx}`)?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (idx < pedidosPaginados.length - 1) {
        setSelectedIndex(idx + 1);
        const nextBtn = document.getElementById(`btn-detalle-ped-${idx + 1}`);
        if (nextBtn) {
          nextBtn.focus();
        } else {
          document.getElementById(`ped-row-${idx + 1}`)?.focus();
        }
      } else {
        document.getElementById('btn-pag-bottom-pedidos-clientes-ant')?.focus();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (idx > 0) {
        setSelectedIndex(idx - 1);
        const prevBtn = document.getElementById(`btn-detalle-ped-${idx - 1}`);
        if (prevBtn) {
          prevBtn.focus();
        } else {
          document.getElementById(`ped-row-${idx - 1}`)?.focus();
        }
      } else {
        document.getElementById('btn-pag-pedidos-clientes-sig')?.focus();
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      abrirDetalle(ped, idx);
    }
  };

  // Imán de foco y oyentes globales para PestanaPedidos
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (pedidoSeleccionado || modalEntregaAbierto || document.querySelector('[role="dialog"]')) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cerrarDetallePedido();
        }
        return;
      }

      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') return;

      const active = document.activeElement as HTMLElement | null;
      const activeTag = active?.tagName;

      if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && activeTag !== 'SELECT') {
          const searchInput = document.getElementById('buscador-pedidos') as HTMLInputElement | null;
          if (searchInput) {
            searchInput.focus();
          }
        }
      }
    };

    const enforceFocus = () => {
      if (pedidoSeleccionado || modalEntregaAbierto || document.querySelector('[role="dialog"]')) return;
      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') return;

      const active = document.activeElement;
      const activeTag = active?.tagName;
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'BUTTON' ||
        activeTag === 'SELECT' ||
        activeTag === 'A' ||
        active?.closest('[role="button"]') ||
        active?.hasAttribute('data-row')
      ) {
        return;
      }

      const row = document.getElementById(`ped-row-${selectedIndex}`) || document.getElementById('ped-row-0');
      if (row) {
        row.focus();
      } else {
        const searchInput = document.getElementById('buscador-pedidos') as HTMLInputElement | null;
        if (searchInput) {
          searchInput.focus();
        }
      }
    };

    const handleWindowFocus = () => setTimeout(enforceFocus, 50);
    const handleGlobalClick = () => setTimeout(enforceFocus, 50);

    setTimeout(enforceFocus, 100);

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('click', handleGlobalClick);

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, [pedidoSeleccionado, modalEntregaAbierto, selectedIndex, pedidosFiltrados.length]);

  // Navegación por teclado dentro del modal de detalle de pedido
  useEffect(() => {
    if (!pedidoSeleccionado || modalEntregaAbierto) return;

    const timer = setTimeout(() => {
      const primerBoton =
        document.getElementById('btn-ped-entregar') ||
        document.getElementById('btn-ped-whatsapp') ||
        document.getElementById('btn-ped-cerrar');
      primerBoton?.focus();
    }, 60);

    const handleModalKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cerrarDetallePedido();
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const focusables = [
          document.getElementById('btn-ped-cerrar'),
          document.getElementById('btn-ped-entregar'),
          document.getElementById('btn-ped-whatsapp'),
          document.getElementById('btn-ped-imprimir'),
          document.getElementById('btn-ped-cancelar')
        ].filter(Boolean) as HTMLElement[];

        if (focusables.length > 0) {
          const currentIndex = focusables.indexOf(active as HTMLElement);
          if (e.shiftKey) {
            const prev = currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1;
            focusables[prev]?.focus();
          } else {
            const next = currentIndex === -1 || currentIndex >= focusables.length - 1 ? 0 : currentIndex + 1;
            focusables[next]?.focus();
          }
        }
        return;
      }

      const btnCerrar = document.getElementById('btn-ped-cerrar');
      const btnEntregar = document.getElementById('btn-ped-entregar');
      const btnWhatsApp = document.getElementById('btn-ped-whatsapp');
      const btnImprimir = document.getElementById('btn-ped-imprimir');
      const btnCancelar = document.getElementById('btn-ped-cancelar');

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (active === btnCerrar) {
          (btnEntregar || btnWhatsApp || btnImprimir)?.focus();
        } else if (active === btnEntregar) {
          btnImprimir?.focus();
        } else if (active === btnWhatsApp) {
          (btnCancelar || btnImprimir)?.focus();
        } else if (active === btnImprimir || active === btnCancelar) {
          btnCerrar?.focus();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (active === btnImprimir) {
          (btnEntregar || btnCerrar)?.focus();
        } else if (active === btnCancelar) {
          (btnWhatsApp || btnCerrar)?.focus();
        } else if (active === btnEntregar || active === btnWhatsApp) {
          btnCerrar?.focus();
        } else if (active === btnCerrar) {
          (btnCancelar || btnImprimir)?.focus();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (active === btnEntregar) {
          btnWhatsApp?.focus();
        } else if (active === btnWhatsApp) {
          (btnEntregar || btnImprimir)?.focus();
        } else if (active === btnImprimir) {
          (btnCancelar || btnImprimir)?.focus();
        } else if (active === btnCancelar) {
          btnImprimir?.focus();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (active === btnWhatsApp) {
          (btnEntregar || btnWhatsApp)?.focus();
        } else if (active === btnEntregar) {
          (btnWhatsApp || btnEntregar)?.focus();
        } else if (active === btnCancelar) {
          btnImprimir?.focus();
        } else if (active === btnImprimir) {
          (btnCancelar || btnImprimir)?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleModalKeyDown, { capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleModalKeyDown, { capture: true });
    };
  }, [pedidoSeleccionado, modalEntregaAbierto]);

  // Navegación dentro del modal de entrega / cobrar saldo
  useEffect(() => {
    if (!modalEntregaAbierto) return;

    const timer = setTimeout(() => {
      const target =
        document.getElementById(`btn-pago-saldo-${metodoCobroSaldo}`) ||
        document.getElementById('btn-entrega-confirmar') ||
        document.getElementById('btn-entrega-cerrar');
      target?.focus();
    }, 60);

    const handleEntregaKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setModalEntregaAbierto(false);
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const focusables = [
          document.getElementById('btn-entrega-cerrar'),
          document.getElementById('btn-pago-saldo-EFECTIVO'),
          document.getElementById('btn-pago-saldo-YAPE'),
          document.getElementById('btn-pago-saldo-TARJETA'),
          document.getElementById('btn-entrega-cancelar'),
          document.getElementById('btn-entrega-confirmar')
        ].filter(Boolean) as HTMLElement[];

        if (focusables.length > 0) {
          const currentIndex = focusables.indexOf(active as HTMLElement);
          if (e.shiftKey) {
            const prev = currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1;
            focusables[prev]?.focus();
          } else {
            const next = currentIndex === -1 || currentIndex >= focusables.length - 1 ? 0 : currentIndex + 1;
            focusables[next]?.focus();
          }
        }
        return;
      }

      const metodos: ('EFECTIVO' | 'YAPE' | 'TARJETA')[] = ['EFECTIVO', 'YAPE', 'TARJETA'];
      if (active?.id.startsWith('btn-pago-saldo-')) {
        const curM = active.id.replace('btn-pago-saldo-', '') as 'EFECTIVO' | 'YAPE' | 'TARJETA';
        const curIdx = metodos.indexOf(curM);
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          const nextM = metodos[(curIdx + 1) % metodos.length];
          setMetodoCobroSaldo(nextM);
          document.getElementById(`btn-pago-saldo-${nextM}`)?.focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          const prevM = metodos[(curIdx - 1 + metodos.length) % metodos.length];
          setMetodoCobroSaldo(prevM);
          document.getElementById(`btn-pago-saldo-${prevM}`)?.focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          document.getElementById('btn-entrega-confirmar')?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          document.getElementById('btn-entrega-cerrar')?.focus();
        }
      } else if (active?.id === 'btn-entrega-confirmar') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          document.getElementById('btn-entrega-cancelar')?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          document.getElementById(`btn-pago-saldo-${metodoCobroSaldo}`)?.focus();
        }
      } else if (active?.id === 'btn-entrega-cancelar') {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          document.getElementById('btn-entrega-confirmar')?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          document.getElementById(`btn-pago-saldo-${metodoCobroSaldo}`)?.focus();
        }
      } else if (active?.id === 'btn-entrega-cerrar') {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          document.getElementById(`btn-pago-saldo-${metodoCobroSaldo}`)?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleEntregaKeyDown, { capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleEntregaKeyDown, { capture: true });
    };
  }, [modalEntregaAbierto, metodoCobroSaldo]);

  // Entregar pedido y cobrar saldo pendiente
  const handleEntregarPedido = async () => {
    if (!pedidoSeleccionado) return;
    setProcesandoAccion(true);
    try {
      const saldo = pedidoSeleccionado.saldo_pendiente;

      // Si había saldo pendiente y se cobró en efectivo, registrar en caja abierta
      if (saldo > 0 && metodoCobroSaldo === 'EFECTIVO') {
        const { data: sesionActiva } = await supabase
          .from('cash_sessions')
          .select('id')
          .eq('status', 'OPEN')
          .maybeSingle();

        if (sesionActiva) {
          await supabase.from('cash_movements').insert({
            session_id: sesionActiva.id,
            type: 'INCOME',
            amount: saldo,
            description: `Liquidación Pedido ${pedidoSeleccionado.numero} · ${pedidoSeleccionado.cliente_nombre}`,
            user_id: empleado?.id
          });
        }
      }

      // Marcar pedido como ENTREGADO y saldo en 0
      const { error: updErr } = await supabase
        .from('pedidos_clientes')
        .update({
          estado: 'ENTREGADO',
          saldo_pendiente: 0
        })
        .eq('id', pedidoSeleccionado.id);

      if (updErr) throw updErr;

      // Actualizar en el estado local
      setPedidos((prev) =>
        prev.map((p) =>
          p.id === pedidoSeleccionado.id ? { ...p, estado: 'ENTREGADO', saldo_pendiente: 0 } : p
        )
      );
      setPedidoSeleccionado((prev) =>
        prev ? { ...prev, estado: 'ENTREGADO', saldo_pendiente: 0 } : null
      );
      setModalEntregaAbierto(false);

      alert(`✅ Pedido ${pedidoSeleccionado.numero} entregado exitosamente.${saldo > 0 ? ` Se registró el cobro de S/ ${formatearMonto(saldo)} (${metodoCobroSaldo}).` : ''}`);
    } catch (err: any) {
      console.error('Error al entregar pedido:', err);
      alert(`No se pudo procesar la entrega: ${err.message || 'Error desconocido'}`);
    } finally {
      setProcesandoAccion(false);
    }
  };

  // Cancelar pedido y restaurar stock reservado
  const handleCancelarPedido = async () => {
    if (!pedidoSeleccionado) return;
    const ok = confirm(
      `¿Está seguro de CANCELAR el pedido ${pedidoSeleccionado.numero}?\n\n⚠️ Esta acción devolverá automáticamente la mercadería reservada al inventario.`
    );
    if (!ok) return;

    setProcesandoAccion(true);
    try {
      // 1. Obtener detalles para saber qué devolver
      let items = detallesModal;
      if (items.length === 0) {
        const { data } = await supabase
          .from('pedido_detalles')
          .select('*')
          .eq('pedido_id', pedidoSeleccionado.id);
        if (data) {
          items = data.map((d: any) => ({
            id: d.id,
            product_id: d.product_id,
            product_name: d.product_name,
            quantity: Number(d.quantity),
            price: Number(d.price),
            subtotal: Number(d.subtotal)
          }));
        }
      }

      // 2. Restaurar stock de cada producto
      for (const item of items) {
        if (item.product_id) {
          const { data: prodDb } = await supabase
            .from('products')
            .select('quantity')
            .eq('id', item.product_id)
            .single();

          if (prodDb) {
            const stockRestaurado = Number(prodDb.quantity || 0) + item.quantity;
            await supabase
              .from('products')
              .update({ quantity: stockRestaurado })
              .eq('id', item.product_id);

            // Registrar movimiento de devolución de stock
            await supabase.from('inventory_movements').insert({
              product_id: item.product_id,
              product_name: item.product_name,
              change_amount: item.quantity,
              operation_type: 'CANCELACION_PEDIDO',
              reason: `Devolución Stock - Pedido #${pedidoSeleccionado.numero}`,
              notes: `Cancelado · Cliente: ${pedidoSeleccionado.cliente_nombre}`,
              user: empleado?.nombre || 'Sistema',
              is_synced: 1
            });
          }
        }
      }

      // 3. Marcar pedido como CANCELADO
      const { error: updErr } = await supabase
        .from('pedidos_clientes')
        .update({ estado: 'CANCELADO' })
        .eq('id', pedidoSeleccionado.id);

      if (updErr) throw updErr;

      setPedidos((prev) =>
        prev.map((p) => (p.id === pedidoSeleccionado.id ? { ...p, estado: 'CANCELADO' } : p))
      );
      setPedidoSeleccionado((prev) => (prev ? { ...prev, estado: 'CANCELADO' } : null));

      alert(`✅ Pedido ${pedidoSeleccionado.numero} cancelado. Los productos se restauraron al inventario.`);
    } catch (err: any) {
      console.error('Error cancelando pedido:', err);
      alert(`No se pudo cancelar el pedido: ${err.message || 'Error desconocido'}`);
    } finally {
      setProcesandoAccion(false);
    }
  };

  const handleWhatsApp = (ped: PedidoCliente, items: DetallePedido[]) => {
    const tel = (ped.cliente_telefono || '').replace(/[^0-9]/g, '');
    const telefonoDestino = tel.length === 9 ? `51${tel}` : tel;

    const fechaStr = new Date(ped.fecha_entrega).toLocaleDateString();
    const horaStr = new Date(ped.fecha_entrega).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const lineas = items
      .map((d) => `• ${d.quantity}x ${d.product_name}`)
      .join('\n');

    let textoEstado = `¡Su pedido ya está listo para recojo!`;
    if (ped.estado === 'ENTREGADO') {
      textoEstado = `¡Muchas gracias por su compra! Su pedido ha sido entregado exitosamente.`;
    }

    const mensaje = encodeURIComponent(
      `*PEDIDO ${ped.numero}*\n` +
      `Estimado(a) ${ped.cliente_nombre}:\n` +
      `${textoEstado}\n\n` +
      `Artículos:\n${lineas}\n\n` +
      `*Total:* S/ ${formatearMonto(ped.total)}\n` +
      `*Adelanto registrado:* S/ ${formatearMonto(ped.adelanto)}\n` +
      `*Saldo pendiente:* S/ ${formatearMonto(ped.saldo_pendiente)}\n` +
      `Fecha acordada: ${fechaStr} a las ${horaStr}`
    );

    const url = telefonoDestino
      ? `https://wa.me/${telefonoDestino}?text=${mensaje}`
      : `https://wa.me/?text=${mensaje}`;

    window.open(url, '_blank');
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 gap-4 sm:gap-6">

      {/* BUSCADOR Y FILTROS (fuera del marco de la lista, como Inventario) */}
      <div className="flex flex-col xl:flex-row gap-3 sm:gap-4 items-stretch xl:items-center justify-between shrink-0">
        <div className="buscador-sobrio w-full xl:flex-1 shrink-0">
          <div className="buscador-sobrio__icono"><Search size={18} /></div>
          <input
            id="buscador-pedidos"
            type="text"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); setSearch(''); return; } if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); document.getElementById('tab-encargos-pedidos')?.focus(); return; } handleSearchKeyDown(e); }}
            placeholder="BUSCAR POR NRO, CLIENTE, DNI, TELÉFONO..."
            style={{ paddingRight: search ? '8rem' : undefined }}
          />
          {search && (
            <div className="buscador-sobrio__match">
              <span className="buscador-sobrio__conteo">{pedidosFiltrados.length} MATCH</span>
              <button 
                id="btn-borrar-buscador-pedidos"
                type="button" 
                title="Borrar búsqueda" 
                className="buscador-sobrio__borrar"
                onClick={() => { setSearch(''); document.getElementById('buscador-pedidos')?.focus(); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setSearch('');
                    document.getElementById('buscador-pedidos')?.focus();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    const inp = document.getElementById('buscador-pedidos') as HTMLInputElement | null;
                    if (inp) {
                      inp.focus();
                      inp.setSelectionRange(inp.value.length, inp.value.length);
                    }
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    document.getElementById(`btn-filtro-ped-${filtroEstado}`)?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.stopPropagation();
                    const row = document.getElementById('ped-row-0');
                    row?.focus();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                    document.getElementById('tab-encargos-pedidos')?.focus();
                  }
                }}
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>

        {/* FILTROS DE ESTADO */}
        <div className="pestanas-sobrias pestanas-filtro flex overflow-x-auto w-full xl:w-auto shrink-0">
          {ESTADOS_PED.map((est, index) => (
            <button
              key={est}
              id={`btn-filtro-ped-${est}`}
              data-activa={filtroEstado === est}
              type="button"
              onClick={() => setFiltroEstado(est)}
              onKeyDown={(e) => handleFiltroKeyDown(e, index, est)}
              className={`px-2.5 py-1 text-[11px] font-black uppercase border-2 border-[var(--color-ink)] transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-ink)] ${
                filtroEstado === est
                  ? 'bg-[var(--color-ink)] text-white shadow-[2px_2px_0_0_black]'
                  : 'bg-white text-[var(--color-ink)] hover:bg-gray-100'
              }`}
            >
              {est}
            </button>
          ))}
        </div>
      </div>

      {/* TABLA DE PEDIDOS */}
      <div className="flex-1 overflow-y-auto custom-scrollbar tabla-marco flex flex-col">
        {loading ? (
          <div className="p-12 text-center text-xs font-bold text-[var(--color-muted)] uppercase tracking-widest">
            Cargando pedidos...
          </div>
        ) : (
          <>
            <PaginacionSobrio
              pagina={pagPedidos}
              totalPaginas={totalPagPedidos}
              onCambiar={setPagPedidos}
              prefijo="pedidos-clientes"
              posicion="top"
              selectorFilas="#tabla-pedidos-clientes [data-row='true']"
              idBuscador="buscador-pedidos"
              idFocoIzquierda="btn-filtro-ped-TODOS"
            />
            <div id="tabla-pedidos-clientes" className="divide-y divide-[var(--color-border)]">
            {pedidosFiltrados.length === 0 ? (
              <div className="vacio-sobrio"><Search size={32} />No se registran pedidos con esos parámetros.</div>
            ) : (
            pedidosPaginados.map((ped, idx) => {
              const isSelected = selectedIndex === idx;
              const entregaDate = new Date(ped.fecha_entrega);
              const entregaStr = entregaDate.toLocaleDateString();
              const entregaHora = entregaDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

              const hoy = new Date().toISOString().split('T')[0];
              const fechaIso = ped.fecha_entrega.split('T')[0];
              const esHoy = hoy === fechaIso && ped.estado === 'PENDIENTE';
              const estaVencido = new Date() > entregaDate && ped.estado === 'PENDIENTE';

              const badgeEstado = {
                PENDIENTE: 'bg-[var(--color-warning-bg,#fef3c7)] text-[var(--color-warning-text,#d97706)] border-[var(--color-warning,#f59e0b)]',
                ENTREGADO: 'bg-[var(--color-accent-bg,#dcfce7)] text-[var(--color-accent,#16a34a)] border-[var(--color-accent,#16a34a)]',
                CANCELADO: 'bg-[var(--color-danger-bg,#fee2e2)] text-[var(--color-danger,#dc2626)] border-[var(--color-danger,#dc2626)]'
              }[ped.estado] || 'bg-[var(--color-bg-2)] text-[var(--color-muted)] border-[var(--color-border)]';

              return (
                <div
                  key={ped.id}
                  id={`ped-row-${idx}`}
                  data-row="true"
                  data-ped-id={ped.id}
                  role="button"
                  tabIndex={0}
                  onFocus={() => setSelectedIndex(idx)}
                  onClick={() => abrirDetalle(ped, idx)}
                  onKeyDown={(e) => handleRowKeyDown(e, idx, ped)}
                  className={`p-3 sm:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 cursor-pointer transition-all border-2 ${
                    isSelected
                      ? 'bg-[var(--color-bg-2)] border-[var(--color-accent)] shadow-[2px_2px_0_0_black] ring-2 ring-[var(--color-accent)]'
                      : esHoy
                      ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning)] hover:bg-[var(--color-bg-2)]'
                      : 'bg-[var(--color-surface)] border-transparent hover:bg-[var(--color-bg-2)]'
                  } focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:bg-[var(--color-bg-2)] focus:border-[var(--color-accent)]`}
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-[var(--color-ink)] tracking-wider">
                        {ped.numero}
                      </span>
                      <span className={`px-2 py-0.5 text-[9px] font-black uppercase border ${badgeEstado}`}>
                        {ped.estado}
                      </span>
                      {esHoy && (
                        <span className="px-1.5 py-0.5 text-[9px] font-black uppercase bg-red-600 text-white animate-pulse">
                          ¡ENTREGA HOY!
                        </span>
                      )}
                      {estaVencido && !esHoy && (
                        <span className="px-1.5 py-0.5 text-[9px] font-black uppercase bg-red-100 text-red-700 border border-red-400">
                          FECHA PASADA
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-black uppercase text-[var(--color-ink)] truncate">
                      {ped.cliente_nombre}
                    </span>
                    <span className="text-[11px] font-bold text-[var(--color-muted)] flex items-center gap-2">
                      <span>Entrega: {entregaStr} {entregaHora}</span>
                      {ped.cliente_telefono && (
                        <>
                          <span>·</span>
                          <span>Tel: {ped.cliente_telefono}</span>
                        </>
                      )}
                      {ped.vendedor && (
                        <>
                          <span>·</span>
                          <span>Atendido por: {ped.vendedor}</span>
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 self-end sm:self-center">
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-[var(--color-muted)] flex items-center gap-1 justify-end">
                        Total: S/ {formatearMonto(ped.total)} · Adelanto: S/ {formatearMonto(ped.adelanto)}
                      </div>
                      <div className={`text-base font-black ${ped.saldo_pendiente > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {ped.saldo_pendiente > 0 ? `Saldo: S/ ${formatearMonto(ped.saldo_pendiente)}` : 'PAGADO COMPLETO'}
                      </div>
                    </div>

                    <button
                      id={`btn-detalle-ped-${idx}`}
                      data-btn-detalle="true"
                      type="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        abrirDetalle(ped, idx);
                      }}
                      onKeyDown={(e) => handleBtnDetalleKeyDown(e, idx, ped)}
                      className="px-3 py-1.5 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-accent)] text-xs font-black uppercase tracking-wider shadow-[2px_2px_0_0_black] focus:outline-none focus:ring-2 focus:ring-amber-400 focus:bg-[var(--color-accent)] cursor-pointer"
                    >
                      Ver Pedido
                    </button>
                  </div>
                </div>
              );
            })
            )}
            </div>
            <PaginacionSobrio
              pagina={pagPedidos}
              totalPaginas={totalPagPedidos}
              onCambiar={setPagPedidos}
              prefijo="pedidos-clientes"
              posicion="bottom"
              selectorFilas="#tabla-pedidos-clientes [data-row='true']"
              idBuscador="buscador-pedidos"
            />
          </>
        )}
      </div>

      {/* MODAL DETALLE DE PEDIDO */}
      {pedidoSeleccionado && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) cerrarDetallePedido();
          }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-2 sm:p-4"
        >
          <div className="ventana-sobria bg-[var(--color-surface,#fff)] border-2 border-[var(--color-ink)] flex flex-col max-h-[92vh] w-full max-w-xl animate-fade-in text-[var(--color-ink)]">

            {/* CABECERA */}
            <div style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties} className="ventana-cabecera bg-[var(--color-ink)] text-white p-3 sm:p-4 flex justify-between items-center border-b-2 border-[var(--color-ink)]">
              <div>
                <h3 className="ventana-cabecera__titulo text-base font-black uppercase tracking-wider flex items-center gap-2">
                  <Package size={18} className="text-amber-400" />
                  {pedidoSeleccionado.numero} · Ficha de Pedido por Encargo
                </h3>
                <span className="text-[11px] font-bold text-gray-300">
                  Estado: <strong>{pedidoSeleccionado.estado}</strong>
                </span>
              </div>
              <button
                id="btn-ped-cerrar"
                type="button"
                onClick={cerrarDetallePedido}
                className="ventana-cerrar p-1 hover:bg-[var(--color-danger)] transition-colors cursor-pointer text-white focus:outline-none focus:ring-2 focus:ring-amber-400 focus:bg-[var(--color-danger)]"
                title="Cerrar (Esc)"
              >
                <X size={20} />
              </button>
            </div>

            {/* CUERPO */}
            <div className="p-4 overflow-y-auto flex flex-col gap-4 custom-scrollbar">

              {/* DATOS CLIENTE Y ENTREGA */}
              <div className="bg-[var(--color-bg)] p-3 border-2 border-[var(--color-border)] text-xs flex flex-col gap-1">
                <div>Cliente: <strong className="uppercase">{pedidoSeleccionado.cliente_nombre}</strong></div>
                {pedidoSeleccionado.cliente_documento && <div>Doc: <strong>{pedidoSeleccionado.cliente_documento}</strong></div>}
                {pedidoSeleccionado.cliente_telefono && <div>Teléfono: <strong>{pedidoSeleccionado.cliente_telefono}</strong></div>}
                <div>
                  📅 Fecha Prometida de Entrega:{' '}
                  <strong className="text-[var(--color-warning)]">
                    {new Date(pedidoSeleccionado.fecha_entrega).toLocaleString()}
                  </strong>
                </div>
                {pedidoSeleccionado.observaciones && (
                  <div className="mt-1 pt-1 border-t border-[var(--color-border)] text-[11px] italic">
                    Notas: {pedidoSeleccionado.observaciones}
                  </div>
                )}
              </div>

              {/* LISTA DE PRODUCTOS RESERVADOS */}
              <div>
                <span className="text-[11px] font-black uppercase tracking-widest text-[var(--color-muted)] mb-1 block">
                  Mercadería Reservada en Inventario
                </span>
                {cargandoDetalles ? (
                  <div className="p-6 text-center text-xs font-bold text-gray-500">
                    Cargando productos...
                  </div>
                ) : (
                  <div className="border-2 border-[var(--color-ink)] divide-y divide-[var(--color-border)] max-h-44 overflow-y-auto">
                    {detallesModal.map((det, i) => (
                      <div key={i} className="p-2 flex justify-between items-center text-xs">
                        <div className="min-w-0 pr-2">
                          <p className="font-black uppercase text-[var(--color-ink)] truncate">
                            {det.product_name}
                          </p>
                          <span className="text-[10px] text-[var(--color-muted)] font-bold">
                            {det.quantity} x S/ {formatearMonto(det.price)}
                            {det.es_mayorista && <span className="ml-1 text-amber-500 font-black">⭐ MAYORISTA</span>}
                          </span>
                        </div>
                        <span className="font-black text-sm text-[var(--color-ink)] shrink-0">
                          S/ {formatearMonto(det.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* CUENTAS DEL PEDIDO */}
              <div className="bg-[var(--color-bg-2)] p-3 border-2 border-[var(--color-border)] flex flex-col gap-1 text-xs text-[var(--color-ink)]">
                <div className="flex justify-between">
                  <span>Total Pedido:</span>
                  <strong className="text-sm">S/ {formatearMonto(pedidoSeleccionado.total)}</strong>
                </div>
                <div className="flex justify-between text-[var(--color-accent)]">
                  <span>Adelanto Pagado:</span>
                  <strong>S/ {formatearMonto(pedidoSeleccionado.adelanto)} {pedidoSeleccionado.metodo_adelanto ? `(${pedidoSeleccionado.metodo_adelanto})` : ''}</strong>
                </div>
                <div className="flex justify-between text-base font-black text-[var(--color-warning)] pt-1 border-t border-[var(--color-border)]">
                  <span>Saldo Pendiente al Recoger:</span>
                  <span>S/ {formatearMonto(pedidoSeleccionado.saldo_pendiente)}</span>
                </div>
              </div>

              {/* ACCIONES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                {pedidoSeleccionado.estado === 'PENDIENTE' && (
                  <button
                    id="btn-ped-entregar"
                    type="button"
                    onClick={() => setModalEntregaAbierto(true)}
                    disabled={procesandoAccion}
                    className="py-2.5 px-3 border-2 border-[var(--color-ink)] bg-emerald-600 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-[3px_3px_0_0_black] hover:bg-emerald-700 cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white focus:brightness-110 transition-all"
                  >
                    <CheckCircle2 size={16} /> Entregar y Cobrar Saldo
                  </button>
                )}

                <button
                  id="btn-ped-whatsapp"
                  type="button"
                  onClick={() => handleWhatsApp(pedidoSeleccionado, detallesModal)}
                  className="py-2.5 px-3 border-2 border-[var(--color-ink)] bg-green-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-[3px_3px_0_0_black] hover:bg-green-600 cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white focus:brightness-110 transition-all"
                >
                  <MessageCircle size={16} /> WhatsApp Cliente
                </button>

                <button
                  id="btn-ped-imprimir"
                  type="button"
                  onClick={() => window.print()}
                  className="py-2.5 px-3 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] text-[var(--color-ink)] font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-[3px_3px_0_0_black] hover:bg-[var(--color-bg-2)] cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white focus:brightness-110 transition-all"
                >
                  <Printer size={16} /> Imprimir Comprobante
                </button>

                {pedidoSeleccionado.estado === 'PENDIENTE' && (
                  <button
                    id="btn-ped-cancelar"
                    type="button"
                    onClick={handleCancelarPedido}
                    disabled={procesandoAccion}
                    className="py-2.5 px-3 border-2 border-red-600 bg-[var(--color-surface)] text-red-600 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-[3px_3px_0_0_red] hover:bg-red-500 hover:text-white cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white focus:brightness-110 transition-all"
                  >
                    <X size={16} /> Cancelar (Devolver Stock)
                  </button>
                )}
              </div>

            </div>

          </div>
        </div>
      )}

      {/* MODAL COBRAR SALDO Y CONFIRMAR ENTREGA */}
      {modalEntregaAbierto && pedidoSeleccionado && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) cerrarDetallePedido();
          }}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[10000] flex items-center justify-center p-3"
        >
          <div className="ventana-sobria bg-[var(--color-surface,#fff)] border-2 border-[var(--color-ink)] shadow-[8px_8px_0_0_black] p-5 w-full max-w-md flex flex-col gap-4 animate-fade-in text-[var(--color-ink)]">
            <div className="ventana-cabecera flex justify-between items-center border-b-2 border-[var(--color-ink)] pb-2">
              <h4 className="font-black text-sm uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 size={18} className="text-emerald-600" /> Confirmar Entrega de Mercadería
              </h4>
              <button
                id="btn-entrega-cerrar"
                type="button"
                onClick={cerrarDetallePedido}
                className="ventana-cerrar p-1 hover:bg-[var(--color-danger)] transition-colors cursor-pointer text-white focus:outline-none focus:ring-2 focus:ring-amber-400 focus:bg-[var(--color-danger)]"
                title="Cerrar (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-[var(--color-ink)] font-bold">
              Se va a registrar la entrega del pedido <strong>{pedidoSeleccionado.numero}</strong> para <strong>{pedidoSeleccionado.cliente_nombre}</strong>.
            </p>

            {pedidoSeleccionado.saldo_pendiente > 0 ? (
              <div className="bg-[var(--color-bg-2)] border-2 border-[var(--color-border)] p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-black uppercase text-[var(--color-muted)]">Saldo a Cobrar:</span>
                  <span className="text-lg font-black text-[var(--color-warning)]">
                    S/ {formatearMonto(pedidoSeleccionado.saldo_pendiente)}
                  </span>
                </div>
                <label className="block text-[10px] font-black uppercase text-[var(--color-muted)]">
                  Medio de Pago del Saldo
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(['EFECTIVO', 'YAPE', 'TARJETA'] as const).map((m) => (
                    <button
                      key={m}
                      id={`btn-pago-saldo-${m}`}
                      type="button"
                      onClick={() => setMetodoCobroSaldo(m)}
                      className={`py-2 text-[10px] font-black uppercase border border-[var(--color-ink)] transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400 ${
                        metodoCobroSaldo === m
                          ? 'bg-[var(--color-ink)] text-white shadow-[2px_2px_0_0_black]'
                          : 'bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-[var(--color-accent-bg)] border-2 border-[var(--color-accent)] p-3 text-xs font-bold text-[var(--color-accent)]">
                El pedido ya fue pagado en su totalidad (Saldo: S/ 0.00). Solo confirme la entrega física.
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                id="btn-entrega-cancelar"
                type="button"
                onClick={cerrarDetallePedido}
                className="flex-1 py-2.5 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] hover:bg-[var(--color-bg-2)] text-[var(--color-ink)] text-xs font-black uppercase tracking-wider cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white transition-all"
              >
                Cancelar
              </button>
              <button
                id="btn-entrega-confirmar"
                type="button"
                onClick={handleEntregarPedido}
                disabled={procesandoAccion}
                className="flex-1 py-2.5 border-2 border-[var(--color-ink)] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider shadow-[3px_3px_0_0_black] cursor-pointer focus:outline-none focus:ring-4 focus:ring-amber-400 focus:border-white transition-all"
              >
                {procesandoAccion ? 'Registrando...' : 'Confirmar Entrega'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
