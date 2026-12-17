import { buscarYOrdenar } from '../../../utils/busqueda';
import { BotonEscanerCelular } from '../../../components/BotonEscanerCelular';
import { buscarProductoPorCodigo } from '../../../utils/decodificarBarras';
import { flechasCaja, irA } from '../tecladoCaja';
import React, { useState, useEffect } from 'react';
import { Search, ScanLine, Package, Plus, AlertTriangle, CheckCircle2, Users, X, Scale, Tag, Boxes } from 'lucide-react';
import {formatearCantidad, formatearMonto } from '../../../utils/formato';
import { esDecimal, unidadDe } from '../../../utils/unidades';
import type { Product } from '../../Inventario/types';
import type { Cliente } from '../types';
import { supabase } from '../../../db/supabase';
import { useEmpleado, usePermiso, puedeVerSeccion } from '../../../utils/permisos';
import { useTiposNegocio } from '../../../utils/tiposNegocio';
import { AvisosEncargos } from './AvisosEncargos';
import { fotoDeCache } from '../../../utils/cacheFotos';

interface Props {
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  productos: Product[];
  onAddToCart: (producto: Product) => void;
  onNavigate?: (view: string) => void;
  clienteSeleccionado?: Cliente | null;
  onAbrirElegirCliente?: () => void;
  onLimpiarCliente?: () => void;
}

export const TerminalBusqueda: React.FC<Props> = ({
  searchQuery,
  setSearchQuery,
  productos,
  onAddToCart,
  onNavigate,
  clienteSeleccionado,
  onAbrirElegirCliente,
  onLimpiarCliente
}) => {
  const empleado = useEmpleado();
  const userEmail = empleado?.email || '';
  const puedeVerFiados = usePermiso('caja_ver_fiados');
  const [time, setTime] = useState<string>('');
  const [fiadosCount, setFiadosCount] = useState<number>(0);
  const tiposNegocio = useTiposNegocio();
  const puedeVerEncargos = puedeVerSeccion(useEmpleado()?.permisos, 'encargos');

  useEffect(() => {
    // 1. Reloj
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString('es-PE', { hour12: false }));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    
    // 2. Función SEGURA para contar fiados
    const fetchFiadosCount = async () => {
      const { count, error } = await supabase
        .from('fiados')
        .select('id', { count: 'exact', head: true })
        .neq('status', 'CANCELADO')
        .neq('status', 'ANULADO');
      
      if (!error) {
        setFiadosCount(count ?? 0);
      }
    };
    
    if (puedeVerFiados) fetchFiadosCount();

    return () => clearInterval(timer);
  }, [puedeVerFiados]);
  // 🔥 NUEVO: Estado para saber qué producto está seleccionado con las flechas
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Celular (18/11/2026): cuando el trabajador toca o desliza los resultados, el teclado debe guardarse y el
  // "imán" del buscador no debe volver a abrirlo. En PC no cambia nada (no hay teclado virtual).
  const resultadosTocados = React.useRef(false);

  const ocultarTeclado = () => {
    resultadosTocados.current = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
  };

  // MOTOR DE BÚSQUEDA ULTRARRÁPIDO
  const filteredProducts = searchQuery.trim() === '' 
    ? [] 
    : buscarYOrdenar(
        productos,
        searchQuery,
        (p) => [p.name, p.code, p.barcode, p.marca, p.modelo, p.medida, p.laboratorio, p.ubicacion],
      ).slice(0, 48);

  // 🔥 NUEVO: Resetear el selector cuando se busca algo nuevo
  useEffect(() => {
    setSelectedIndex(0);
  }, [searchQuery]);

  // 🔥 NUEVO: Auto-scroll para que el selector siempre esté a la vista y no perdamos foco visual
  useEffect(() => {
    const selectedBtn = document.getElementById(`producto-pos-${selectedIndex}`);
    if (selectedBtn) {
      selectedBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedIndex]);

  // 🛡️ ESCUDO DE ESCÁNER GLOBAL (Captura códigos de barras siempre)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'BUTTON' || activeTag === 'A';
      const activeId = document.activeElement?.id || '';
      
      const isCartInput = activeId.startsWith('edit-input-') || activeId.startsWith('edit-price-');

      // 🛡️ Ignorar global listener si hay un modal (ventana flotante) abierto
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      // 1. Evitar robar el foco (para letras y números) si estás escribiendo en otros inputs/modales
      if (isInput) return; 

      // 2. Ignorar teclas de sistema (Shift, Ctrl, F5, etc.)
      if (e.key.length > 1 && e.key !== 'Enter' && e.key !== 'Backspace') return;

      // 🛡️ PARCHE EVICAMP: Si hay un producto seleccionado en la caja (fondo gris), NO robamos los números.
      // Esto permite que el componente TicketVenta capture el número para editar la cantidad o precio.
      // (antes el selector estaba mal escrito y daba error en cada tecla: el imán hacia el buscador nunca llegaba a actuar)
      const isCartSelected = document.querySelector(`.${CSS.escape('bg-[var(--color-muted)]')}`) !== null;
      if (isCartSelected && /^[0-9]$/.test(e.key)) return;

      // 3. Forzar el imán hacia el buscador
      const searchInput = document.getElementById('buscador-global-pos') as HTMLInputElement;
      if (searchInput) searchInput.focus();
    };

    const enforceFocus = () => {
      // Ignorar si hay modales abiertos
      if (document.querySelector('[role="dialog"]')) return;
      // El trabajador tocó/deslizó los resultados en el celular: no devolver el foco al buscador
      // (eso reabría el teclado y le tapaba la vista). Se rearma al volver a tocar el buscador.
      if (resultadosTocados.current) return;

      const activeTag = document.activeElement?.tagName;
      // Si estamos en otro input (ej. cantidad/precio), no robamos el foco
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'BUTTON' || activeTag === 'A') return;
      
      const searchInput = document.getElementById('buscador-global-pos') as HTMLInputElement;
      if (searchInput) searchInput.focus();
    };

    const handleGlobalClick = () => setTimeout(enforceFocus, 50);
    const handleWindowFocus = () => setTimeout(enforceFocus, 50);

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('click', handleGlobalClick);

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, []);

  // SOPORTE PARA FLECHAS, ESCÁNER Y ENTER
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {

    // Si no hay resultados, dejamos que index.tsx maneje otros atajos, pero 'Delete' igual debe limpiar
    if (e.key === 'Delete') {
      e.preventDefault();
      setSearchQuery('');
      return;
    }

    if (e.key === 'ArrowUp') {
      const grilla = document.getElementById('productos-grid-pos');
      const columnas = grilla ? (getComputedStyle(grilla).getPropertyValue('grid-template-columns').split(' ').filter((c) => c.trim() !== '').length || 1) : 1;
      if (filteredProducts.length === 0 || selectedIndex < columnas) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        irA('btn-pos-header-cliente', 'btn-por-cobrar-pos', 'btn-caja-actual-pos');
        return;
      }
    }

    if (filteredProducts.length === 0) return;

    const getColumnsCount = () => {
      const grid = document.getElementById('productos-grid-pos');
      if (grid) {
        const columnsStr = window.getComputedStyle(grid).getPropertyValue('grid-template-columns');
        return columnsStr.split(' ').filter(c => c.trim() !== '').length || 1;
      }
      return 1;
    };

    const cols = getColumnsCount();
    const currentRow = Math.floor(selectedIndex / cols);
    const totalRows = Math.ceil(filteredProducts.length / cols);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      if (currentRow < totalRows - 1) {
        const nextIndex = selectedIndex + cols;
        setSelectedIndex(nextIndex < filteredProducts.length ? nextIndex : filteredProducts.length - 1);
      }
    } else if (e.key === 'ArrowRight') {
      // Si presiona derecha estando en el último producto, dejamos que salte al carrito
      if (selectedIndex === filteredProducts.length - 1) return; 
      
      e.preventDefault();
      e.stopPropagation(); 
      e.nativeEvent.stopImmediatePropagation(); // 🛡️ EVICAMP: Bloqueo absoluto al listener nativo de index.tsx
      if (selectedIndex < filteredProducts.length - 1) {
        setSelectedIndex(prev => prev + 1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      if (currentRow > 0) {
        setSelectedIndex(selectedIndex - cols);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation(); 
      e.nativeEvent.stopImmediatePropagation();
      if (selectedIndex > 0) {
        setSelectedIndex(prev => prev - 1);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const selectedProd = filteredProducts[selectedIndex];
      if (!selectedProd) return;

      const esConsumo = selectedProd.unit === 'CONSUMO' || (selectedProd as any).control_type === 'CONSUMPTION';
      const estaAgotado = !esConsumo && selectedProd.quantity <= 0;
      
      if (!estaAgotado) {
        onAddToCart({ ...selectedProd, unit: esConsumo ? 'CONSUMO' : selectedProd.unit });
        setSearchQuery(''); 
      }
    }
  };

  // Escáner con cámara del celular: si encuentra el producto con stock, lo agrega directo al ticket
  const handleScanCamara = (codigo: string) => {
    const prod = buscarProductoPorCodigo(productos, codigo);
    if (prod) {
      const esConsumo = prod.unit === 'CONSUMO' || (prod as any).control_type === 'CONSUMPTION';
      const estaAgotado = !esConsumo && prod.quantity <= 0;
      if (!estaAgotado) {
        onAddToCart({ ...prod, unit: esConsumo ? 'CONSUMO' : prod.unit });
        setSearchQuery('');
        return;
      }
    }
    setSearchQuery(codigo);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-surface)] border-2 border-[var(--color-ink)] relative rounded-none">
      {/* Barra superior de acento (Plano Técnico) */}
      <div className="h-2 w-full bg-[var(--color-accent)] shrink-0 rounded-none"></div>

      {/* HEADER DE BÚSQUEDA TIPO TERMINAL */}
      <div className="bg-[var(--color-surface)] px-3 py-2 sm:px-4 border-b border-[var(--color-border)] shrink-0 rounded-none">
        {/* El dueño quiere TODO en una fila: título corto POS + ID, hora, cliente y los tres avisos. */}
        <div className="flex flex-col gap-2 mb-2 xl:flex-row xl:items-center xl:justify-between">
          {/* En celular el nombre ya está en la barra de arriba («CAJA»): sin el título POS repetido */}
          <div className="flex items-center min-w-0 shrink-0 max-md:hidden">
            <h1 id="titulo-pos-caja" className="text-sm sm:text-base font-black text-[var(--color-ink)] uppercase tracking-widest flex items-center gap-2 whitespace-nowrap">
              <ScanLine className="text-[var(--color-ink)]" size={18} /> POS
            </h1>
          </div>

          <div className="pos-fila-cliente-avisos flex flex-wrap items-center justify-between gap-2 min-w-0 xl:flex-nowrap xl:flex-1">
            <div className="flex flex-wrap items-center justify-end gap-2 lg:gap-3 xl:gap-1 2xl:gap-3 min-w-0 xl:flex-nowrap">
            <div id="id-pos-caja" className="hidden md:flex items-center min-w-0 xl:min-w-[72px] xl:shrink-0 border border-[var(--color-border)] pl-2 pr-3 xl:pr-2 2xl:pr-3 py-1 bg-white">
              <div className="h-2 w-2 bg-[var(--color-accent)] animate-pulse mr-2"></div>
              <span className="text-xs font-black text-[var(--color-ink)] uppercase tracking-[0.1em] truncate">
                ID: <span className="text-[var(--color-muted)]">{userEmail.split('@')[0]}</span>
              </span>
            </div>

            <div id="hora-pos-caja" className="hidden sm:flex items-center whitespace-nowrap border border-[var(--color-border)] px-3 xl:px-2 2xl:px-3 py-1 bg-[var(--color-bg)] text-xs font-black uppercase tracking-widest text-[var(--color-ink)]">
              [ {time} ]
            </div>

            {onAbrirElegirCliente && (
              <div className="flex items-center shrink-0">
                <button
                  id="btn-pos-header-cliente"
                  type="button"
                  onClick={onAbrirElegirCliente}
                  onKeyDown={flechasCaja('btn-pos-header-cliente')}
                  title="Elegir o cambiar cliente para esta venta (F3 o clic)"
                  className={`flex items-center whitespace-nowrap border-2 border-[var(--color-ink)] px-2 sm:px-3 xl:px-2 2xl:px-3 py-1 text-[12px] font-black uppercase tracking-widest bg-white text-[var(--color-ink)] hover:bg-[var(--color-accent)] transition-all cursor-pointer ${
                    clienteSeleccionado && onLimpiarCliente ? 'border-r-0' : ''
                  }`}
                >
                  <Users size={13} className="mr-1.5 text-[var(--color-ink)]" />
                  {clienteSeleccionado ? (
                    <span className="flex items-center gap-1.5">
                      {clienteSeleccionado.esMayorista && (
                        <span className="bg-amber-400 text-black px-1 text-[9px] font-black rounded-none">⭐ MAY</span>
                      )}
                      {clienteSeleccionado.descuentoPorcentaje != null && clienteSeleccionado.descuentoPorcentaje > 0 && (
                        <span className="bg-[var(--color-success)] text-white px-1 text-[9px] font-black rounded-none">🏷️ -{clienteSeleccionado.descuentoPorcentaje}%</span>
                      )}
                      <span>
                        CLI: <span className="text-[var(--color-accent-dark)] font-black">{clienteSeleccionado.nombre}</span>{' '}
                        <span className="atajo-teclado text-[10px] text-[var(--color-subtle)]">(F3)</span>
                      </span>
                    </span>
                  ) : (
                    <span>
                      CLIENTE <span className="atajo-teclado text-[10px] text-[var(--color-subtle)]">(F3)</span>
                    </span>
                  )}
                </button>
                {clienteSeleccionado && onLimpiarCliente && (
                  <button
                    id="btn-limpiar-cliente-pos"
                    type="button"
                    onClick={onLimpiarCliente}
                    onKeyDown={flechasCaja('btn-limpiar-cliente-pos')}
                    title="Quitar cliente (Shift+F3 o clic en ✕)"
                    className="border-2 border-[var(--color-ink)] bg-white hover:bg-[var(--color-danger)] hover:text-white px-2 py-1 text-[var(--color-muted)] transition-colors cursor-pointer flex items-center justify-center"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}
            </div>

            {(puedeVerFiados || puedeVerEncargos) && (
          <div id="avisos-caja" className="grid grid-flow-col auto-cols-fr gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end xl:gap-1 2xl:gap-2 xl:shrink-0 xl:flex-nowrap">
            {puedeVerFiados && (
              <button
                // "Por cobrar" abre la sección Clientes directo en la pestaña Créditos
                id="btn-por-cobrar-pos"
                type="button"
                onKeyDown={flechasCaja('btn-por-cobrar-pos')}
                onClick={() => { try { sessionStorage.setItem('clientes_pestana', 'CREDITOS'); } catch { /* sin almacenamiento */ } onNavigate?.('clientes'); }}
                title={fiadosCount > 0 ? 'Hay deudas pendientes por cobrar' : 'Nadie tiene deudas pendientes'}
                className={`flex items-center justify-center shrink-0 whitespace-nowrap border-2 px-1.5 sm:px-3 xl:px-1.5 2xl:px-3 py-1.5 sm:py-1 text-[11px] sm:text-[12px] font-black uppercase tracking-normal sm:tracking-widest transition-all cursor-pointer rounded-none ${
                  fiadosCount > 0
                    ? 'border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-[var(--color-warning-dark)] hover:bg-[var(--color-warning)] hover:text-white animate-pulse'
                    : 'border-[var(--color-accent)] bg-[var(--color-accent-bg)] text-[var(--color-accent-dark)] hover:bg-[var(--color-accent)] hover:text-white'
                }`}
              >
                {fiadosCount > 0 ? <AlertTriangle size={12} className="mr-1.5 sm:mr-2" /> : <CheckCircle2 size={12} className="mr-1.5 sm:mr-2" />}
                <span className="aviso-corto">Cobrar:&nbsp;</span><span className="aviso-largo hidden">Por cobrar:&nbsp;</span>{fiadosCount}
              </button>
            )}

            {/* Encargos (12/11/2026): avisos de cotizaciones y pedidos; abren su pestaña */}
            {puedeVerEncargos && (
              <AvisosEncargos
                conPedidos={tiposNegocio.includes('comercio')}
                onAbrir={(p) => { try { sessionStorage.setItem('encargos_pestana', p); } catch { /* sin almacenamiento */ } onNavigate?.('encargos'); }}
              />
            )}
            </div>
            )}
          </div>
        </div>

        <div className="flex gap-3">
          {/* Estricto diseño monocrático, sin sombras difuminadas ni redondeos */}
          <div className={`flex-1 relative flex items-center border-2 border-[var(--color-ink)] bg-white transition-all rounded-none z-10 ${searchQuery.length === 0 ? 'focus-within:border-[var(--color-ink)] focus-within:ring-4 focus-within:ring-[var(--color-accent)]' : 'focus-within:ring-2 focus-within:ring-[var(--color-muted)]'}`}>
            <div className="w-10 h-10 flex items-center justify-center bg-[var(--color-ink)] text-white shrink-0 rounded-none">
              <Search size={20} />
            </div>
            <div className="flex flex-col flex-1 px-4 relative">
              <input id="buscador-global-pos"
                type="text" 
                autoFocus
                placeholder="ESCANEAS AQUÍ, O ESCRIBES NOMBRE/CÓDIGO (Presiona Enter)" 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={() => { resultadosTocados.current = false; }}
                autoComplete="off"
                spellCheck={false}
                autoCorrect="off"
                className="w-full h-10 bg-transparent text-base font-black text-[var(--color-ink)] uppercase outline-none placeholder:text-[var(--color-muted)]/50 rounded-none"
              />
            </div>
            <BotonEscanerCelular
              id="btn-escaner-pos"
              onScan={handleScanCamara}
              titulo="Escanear producto con la cámara del celular"
              className="w-10 h-10 !px-0 !border-0 !border-l-2 !border-[var(--color-ink)]"
            />
            {/* Botón de respaldo para esconder el teclado del celular si vuelve a aparecer. Solo en celular. */}
            <button
              id="btn-listo-teclado-pos"
              type="button"
              onClick={ocultarTeclado}
              title="Guardar el teclado del celular"
              data-evitar-iman-teclado
              className="solo-celular-escaner shrink-0 w-10 h-10 flex items-center justify-center bg-[var(--color-ink)] text-white font-black text-xs border-l-2 border-[var(--color-ink)] cursor-pointer rounded-none"
            >
              ✓
            </button>
          </div>
        </div>
      </div>

      {/* ÁREA DE RESULTADOS: al tocar o deslizar se guarda el teclado del celular; el imán del buscador
          ya no lo reabre (18/11/2026). Con mouse/teclado en PC no cambia nada. */}
      <div
        id="resultados-caja"
        data-evitar-iman-teclado
        onTouchStart={ocultarTeclado}
        onScroll={() => { if (window.matchMedia('(pointer: coarse)').matches) ocultarTeclado(); }}
        className="flex-1 min-w-0 w-full p-2 sm:p-3 overflow-y-auto custom-scrollbar flex flex-col bg-[var(--color-bg)]"
      >
        {searchQuery.trim() === '' ? (
          // ESTADO 1: ESPERANDO BÚSQUEDA
          <div className="border border-dashed border-[var(--color-muted)] flex-1 flex flex-col items-center justify-center text-center p-3 lg:p-4 bg-[var(--color-surface)] rounded-none">
            <Package size={48} className="text-[var(--color-muted)] mb-4" />
            <h2 className="text-sm font-black text-[var(--color-ink)] uppercase tracking-widest mb-2">Área de Trabajo</h2>
            <p className="text-[12px] font-bold text-[var(--color-muted)] uppercase tracking-widest max-w-sm">
              Sistema a la espera de identificador (SKU, EAN-13 o Texto).
            </p>
          </div>
        ) : filteredProducts.length === 0 ? (
          // ESTADO 2: SIN RESULTADOS
          <div className="border border-dashed border-[var(--color-ink)] flex-1 flex flex-col items-center justify-center text-center p-3 lg:p-4 bg-[var(--color-surface)] rounded-none">
            <Package size={48} className="text-[var(--color-ink)] opacity-50 mb-4" />
            <h2 className="text-sm font-black text-[var(--color-ink)] uppercase tracking-widest mb-2">Registro Inexistente</h2>
            <p className="text-[12px] font-bold text-[var(--color-muted)] uppercase tracking-widest max-w-sm">
              Verifique la integridad del código en la base de datos.
            </p>
          </div>
        ) : (
          // ESTADO 3: MOSTRAR RESULTADOS
          <div id="productos-grid-pos" className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 sm:gap-4">
            {filteredProducts.map((prod, index) => {
              // LÓGICA CORE: Interceptamos la BD para validar Consumo real
              const esConsumo = prod.unit === 'CONSUMO' || (prod as any).control_type === 'CONSUMPTION';
              const estaAgotado = !esConsumo && prod.quantity <= 0;
              const isSelected = index === selectedIndex; // 🔥 NUEVO: Detecta si está seleccionado

              return (
                <button
                  key={prod.id}
                  id={`producto-pos-${index}`}
                  data-pos-producto="true"
                  tabIndex={-1} // Evita que reciba el foco nativo con el Tab
                  onClick={() => !estaAgotado && onAddToCart({ ...prod, unit: esConsumo ? 'CONSUMO' : prod.unit })}
                  disabled={estaAgotado}
                  className={`p-2 sm:p-2.5 text-left flex flex-col min-w-0 transition-all rounded-none border-2 focus:outline-none focus:ring-0
                    ${isSelected ? 'ring-4 ring-[var(--color-accent)] border-[var(--color-accent)] scale-[1.02] shadow-xl z-10' : ''}
                    ${estaAgotado 
                      ? 'bg-[var(--color-surface)] border-[var(--color-border)] opacity-40 cursor-not-allowed' 
                      : esConsumo
                        ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning)] cursor-pointer hover:shadow-[4px_4px_0_0_var(--color-warning)] hover:-translate-y-1'
                        : esDecimal(prod)
                          ? 'bg-[var(--color-info-bg)] border-[var(--color-info)] cursor-pointer hover:shadow-[4px_4px_0_0_var(--color-info)] hover:-translate-y-1'
                          : 'bg-[var(--color-surface)] border-[var(--color-border)] cursor-pointer hover:border-[var(--color-accent)] hover:shadow-[4px_4px_0_0_#000000] hover:-translate-y-1'
                    }
                  `}
                >
                  {/* Fila de arriba: solo el stock (el código/SKU no importa para vender).
                      Siempre de una sola línea, para que la imagen quede en la misma posición
                      en todas las tarjetas. */}
                  <div data-pos="stock" className="w-full mb-1">
                    {/* Estricto etiquetado de Alto Contraste por Color */}
                    {esConsumo ? (
                      <span className="block w-full text-center text-sm sm:text-base font-black text-black bg-[var(--color-warning)] px-2 py-1.5 uppercase tracking-widest whitespace-nowrap rounded-none">
                        CONSUMO
                      </span>
                    ) : prod.tipoCompuesto === 'COMBO' ? (
                      <span className={`block w-full text-center text-sm sm:text-base font-black px-2 py-1.5 rounded-none uppercase tracking-wide whitespace-nowrap ${
                        estaAgotado
                          ? 'text-red-700 bg-red-100 border border-red-300'
                          : 'text-amber-900 bg-amber-200 border border-amber-400'
                      }`}>
                        {prod.quantity > 0 ? `📦 COMBO: ${prod.quantity}` : '📦 COMBO AGOTADO'}
                      </span>
                    ) : (
                      <span className={`block w-full text-center text-sm sm:text-base font-black px-2 py-1.5 rounded-none uppercase tracking-wide whitespace-nowrap ${
                        estaAgotado
                          ? 'text-[var(--color-muted)] bg-[var(--color-bg)] border border-[var(--color-border)]'
                          : esDecimal(prod)
                            ? 'text-[var(--color-info)] bg-[var(--color-info-bg-2)] border border-[var(--color-info)]'
                            : 'text-[var(--color-ink)] bg-[var(--color-bg)] border border-[var(--color-border)]'
                      }`}>
                        {prod.quantity > 0
                          ? `STK: ${formatearCantidad(prod.quantity, prod.unit)} ${unidadDe(prod).corto === 'UND' ? 'UN' : unidadDe(prod).corto}`
                          : 'AGOTADO'
                        }
                      </span>
                    )}
                  </div>
                  
                  {/* BLOQUE IMAGEN + NOMBRE: contenedor de foto con color distintivo según Kilo / Consumo / Unidad */}
                  <div data-pos="bloque" className="w-full flex flex-col gap-1 sm:gap-1.5 h-[122px] sm:h-[146px] mb-1.5 sm:mb-2">
                    {(() => {
                      const img = (prod as any).image_url || fotoDeCache(prod.id) || (prod as any).image_path || '';
                      const valida = img.startsWith('http') || img.startsWith('data:');
                      const marcoColor = esConsumo
                        ? 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)]'
                        : esDecimal(prod)
                          ? 'border-[var(--color-info)]/40 bg-[var(--color-info-bg-2)]'
                          : prod.tipoCompuesto === 'COMBO'
                            ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/20'
                            : 'border-[var(--color-border)] bg-[var(--color-bg)]';

                      return (
                        <div data-pos="foto" data-sin-foto={valida ? undefined : 'true'} className={`flex-1 min-h-0 flex items-center justify-center border ${marcoColor} overflow-hidden ${estaAgotado ? 'grayscale' : ''}`}>
                          {valida ? (
                            <img
                              src={img}
                              alt={prod.name}
                              loading="lazy"
                              className="max-w-full max-h-full object-contain"
                              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                            />
                          ) : esConsumo ? (
                            <div className="flex flex-col items-center justify-center gap-1 text-[var(--color-warning)]">
                              <Tag size={26} />
                              <span className="text-[9px] font-black uppercase tracking-widest">Consumo</span>
                            </div>
                          ) : esDecimal(prod) ? (
                            <div className="flex flex-col items-center justify-center gap-1 text-[var(--color-info)]">
                              <Scale size={26} />
                              <span className="text-[9px] font-black uppercase tracking-widest">Balanza/Kg</span>
                            </div>
                          ) : prod.tipoCompuesto === 'COMBO' ? (
                            <div className="flex flex-col items-center justify-center gap-1 text-amber-700">
                              <Boxes size={26} />
                              <span className="text-[9px] font-black uppercase tracking-widest">Combo / Kit</span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1 text-[var(--color-muted)]">
                              <Package size={26} />
                              <span className="text-[9px] font-black uppercase tracking-widest">Unidad</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <span data-pos="nombre" className="text-sm sm:text-base font-black text-[var(--color-ink)] uppercase leading-tight line-clamp-2 break-words shrink-0">
                      {prod.name}
                    </span>
                    {Boolean(prod.marca || prod.medida || prod.ubicacion) && (
                      <div data-pos="extra" className="flex flex-wrap items-center gap-1 text-[10px] font-bold text-[var(--color-muted)] uppercase truncate shrink-0">
                        {prod.marca && <span className="text-[var(--color-ink)]">🏷️ {prod.marca}</span>}
                        {prod.medida && <span>· 📏 {prod.medida}</span>}
                        {prod.ubicacion && <span>· 📍 {prod.ubicacion}</span>}
                      </div>
                    )}
                  </div>

                  <div data-pos="pie" className="mt-auto flex items-center justify-between pt-1.5 border-t border-dashed border-[var(--color-border)] w-full">
                    {(() => {
                      const descPct = clienteSeleccionado?.descuentoPorcentaje || 0;
                      const esMayorista = Boolean(clienteSeleccionado?.esMayorista);
                      let precioEfectivo = prod.price;
                      if (descPct > 0) {
                        precioEfectivo = Math.round(prod.price * (1 - descPct / 100) * 100) / 100;
                        if (esMayorista && prod.precioMayorista && prod.precioMayorista < precioEfectivo) {
                          precioEfectivo = prod.precioMayorista;
                        }
                      } else if (esMayorista && prod.precioMayorista) {
                        precioEfectivo = prod.precioMayorista;
                      }

                      if (precioEfectivo < prod.price) {
                        return (
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className="text-base sm:text-lg font-black text-[var(--color-success)] font-mono">
                              S/ {formatearMonto(precioEfectivo)}
                            </span>
                            <span className="text-[11px] line-through text-[var(--color-muted)] font-mono">
                              S/ {formatearMonto(prod.price)}
                            </span>
                          </div>
                        );
                      }
                      return (
                        <span className="text-lg sm:text-xl font-black text-[var(--color-ink)] font-mono">
                          S/ {formatearMonto(prod.price)}
                        </span>
                      );
                    })()}
                    <div data-pos="mas" className={`w-7 h-7 flex items-center justify-center transition-colors rounded-none border text-xs font-black
                      ${estaAgotado 
                        ? 'bg-[var(--color-bg)] border-[var(--color-border)] text-[var(--color-subtle)]' 
                        : esConsumo
                          ? 'bg-[var(--color-warning)] text-black border-[var(--color-warning)]'
                          : esDecimal(prod)
                            ? 'bg-[var(--color-info)] text-black border-[var(--color-info)]'
                            : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-ink)]'
                      }`}
                    >
                      <Plus size={16} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};






