import React from 'react';
import { ShoppingCart, Trash2, Banknote, Pause, Play, Plus, Minus, FileText, Package } from 'lucide-react';
import type { CartItem, Cliente, HeldCart } from '../types';
import { clicConTeclado } from '../../../utils/clicConTeclado';
import { esDecimal, unidadDe } from '../../../utils/unidades';
import { flechasCaja, irA } from '../tecladoCaja';
import { formatearMonto } from '../../../utils/formato';

interface Props {
  selectedIndex?: number;
  colIndex?: number;
  setSelectedIndex: (index: number) => void; // 🛡️ NUEVO
  setColIndex: (index: number) => void;      // 🛡️ NUEVO
  cart: CartItem[];
  setCart: (cart: CartItem[]) => void;
  clienteSeleccionado?: Cliente | null;
  onAbrirElegirCliente?: () => void;
  onLimpiarCliente?: () => void;
  updateQuantity: (id: string, qty: number) => void;
  alternarEscala?: (id: string) => void; // prender/apagar el precio por cantidad de una línea
  updatePrice: (id: string, price: number) => Promise<boolean>;
  activeTabIndex: number;
  heldCarts: (HeldCart | CartItem[])[];
  holdCurrentCart: () => void;
  restoreCart: (index: number) => void;
  onPagar: () => void;
  onCotizar?: () => void;
  onPedido?: () => void;
}

// 🔥 1. SACAMOS LOS COMPONENTES AFUERA PARA QUE NO SE REINICIEN (Evita que se cierre o pierda el foco)
// 🛡️ EVICAMP: Redondeo estándar para evitar saltos como el de 1 a 1.8
const redondearPeso = (peso: number) => {
  return Math.round(peso * 10000) / 10000;
};

// Al tocar un campo se selecciona todo su valor para reemplazarlo al escribir. Con el mouse,
// el navegador quita esa selección al soltar el clic; este hook la conserva.
const useSeleccionarTodo = () => {
  const recienEnfocado = React.useRef(false);
  return {
    seleccionar: (e: React.FocusEvent<HTMLInputElement>) => { e.target.select(); recienEnfocado.current = true; },
    onMouseUp: (e: React.MouseEvent<HTMLInputElement>) => {
      if (recienEnfocado.current) { e.preventDefault(); recienEnfocado.current = false; }
    },
  };
};

const InputPeso = ({ item, updateQuantity, index, setSelectedIndex, setColIndex }: { item: CartItem, updateQuantity: (id: string, qty: number) => void, index: number, setSelectedIndex: (i: number) => void, setColIndex: (i: number) => void }) => {
  const { seleccionar, onMouseUp } = useSeleccionarTodo();
  const [val, setVal] = React.useState(item.cartQuantity.toString());
  React.useEffect(() => { setVal(item.cartQuantity.toString()); }, [item.cartQuantity]);
  // Siempre apunta a la cantidad real más reciente, se actualiza en cada render — a
  // diferencia de un closure normal, no queda "congelado" en el valor de cuando se
  // disparó el cambio.
  const cartQuantityRef = React.useRef(item.cartQuantity);
  cartQuantityRef.current = item.cartQuantity;
  const aplicarCambio = () => {
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      updateQuantity(item.id, redondearPeso(num));
      // 🛠️ Si updateQuantity recorta la cantidad por falta de stock y el resultado queda
      // igual al que ya había en el carrito, el useEffect de arriba no se dispara (la
      // dependencia no cambió) y el cuadro se queda mostrando el número inválido que
      // escribió el cajero. Forzamos el resync un tick después con el valor real (vía ref,
      // no el "item" de este closure, que ya quedó desactualizado).
      setTimeout(() => setVal(cartQuantityRef.current.toString()), 0);
    } else {
      setVal(item.cartQuantity.toString());
    }
  };
  return (
    <input autoComplete="off" id={`edit-input-${index}`}
       type="text" inputMode="decimal" value={val}
       onChange={(e) => setVal(e.target.value.replace(/[^0-9.]/g, ''))}
       onFocus={(e) => {
         seleccionar(e);
         setSelectedIndex(index); // 🛡️ SELECCIONA FILA AL CLIC
         setColIndex(0);          // 🛡️ ENFOCA COLUMNA EDICIÓN
       }}
       onMouseUp={onMouseUp}
       onBlur={aplicarCambio}
       onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
       className="w-full h-full text-center text-sm font-black text-[var(--color-info)] outline-none bg-transparent cursor-text focus:bg-[var(--color-info-bg-2)] rounded-none transition-colors"
    />
  );
};

const InputPrecio = ({ item, updatePrice, index, setSelectedIndex, setColIndex, isSelected }: { item: CartItem, updatePrice: (id: string, price: number) => Promise<boolean>, index: number, setSelectedIndex: (i: number) => void, setColIndex: (i: number) => void, isSelected?: boolean }) => {
  const { seleccionar, onMouseUp } = useSeleccionarTodo();
  const [val, setVal] = React.useState(item.price.toFixed(2));
  React.useEffect(() => { setVal(item.price.toFixed(2)); }, [item.price]);
  const aplicarCambio = () => {
    const num = parseFloat(val);
    // Sin permiso y sin la clave del administrador, el precio vuelve a como estaba
    if (!isNaN(num) && num >= 0) void updatePrice(item.id, num).then((ok) => { if (!ok) setVal(item.price.toFixed(2)); });
    else setVal(item.price.toFixed(2));
  };
  return (
    <div className="flex items-center gap-1 mt-0.5">
      <span className="text-[12px] text-[var(--color-accent)] font-black">S/</span>
      <input autoComplete="off" id={`edit-price-${index}`}
         type="text" inputMode="decimal" value={val}
         onChange={(e) => setVal(e.target.value.replace(/[^0-9.]/g, ''))}
         onFocus={(e) => {
           seleccionar(e); // 🛡️ EVICAMP: Selecciona todo para sobrescribir al instante
           setSelectedIndex(index); 
           setColIndex(1); // 🛡️ AHORA EL PRECIO ES LA COLUMNA 1
         }}
         onMouseUp={onMouseUp}
       onBlur={aplicarCambio}
         onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
         className={`w-16 h-5 max-md:w-24 max-md:h-10 max-md:text-base text-[13px] font-black outline-none px-1 cursor-text rounded-none transition-all ${
           isSelected 
             ? 'bg-[var(--color-accent-bg)] border-2 border-[var(--color-accent)] text-[var(--color-accent)] shadow-[0_0_0_2px_var(--color-accent)]' 
             : 'bg-[var(--color-bg)] border border-[var(--color-line-light)] text-[var(--color-ink)] focus:bg-white focus:border-[var(--color-accent)]'
         }`}
      />
    </div>
  );
};

const InputUnidades = ({ item, updateQuantity, index, setSelectedIndex, setColIndex }: { item: CartItem, updateQuantity: (id: string, qty: number) => void, index: number, setSelectedIndex: (i: number) => void, setColIndex: (i: number) => void }) => {
  const { seleccionar, onMouseUp } = useSeleccionarTodo();
  const [val, setVal] = React.useState(item.cartQuantity.toString());
  React.useEffect(() => { setVal(item.cartQuantity.toString()); }, [item.cartQuantity]);
  const cartQuantityRef = React.useRef(item.cartQuantity);
  cartQuantityRef.current = item.cartQuantity;
  const aplicarCambio = () => {
    const num = parseInt(val, 10);
    if (!isNaN(num) && num > 0) {
      updateQuantity(item.id, num);
      // Ver comentario equivalente en InputPeso: resync por si el valor quedó recortado
      // igual al que ya había (el useEffect no se dispara cuando la dependencia no cambia).
      setTimeout(() => setVal(cartQuantityRef.current.toString()), 0);
    } else {
      setVal(item.cartQuantity.toString());
    }
  };
  return (
    <input autoComplete="off" id={`edit-input-${index}`}
       type="text" inputMode="numeric" pattern="[0-9]*" value={val}
       onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
       onFocus={(e) => {
         seleccionar(e);
         setSelectedIndex(index); // 🛡️ SELECCIONA FILA AL CLIC
         setColIndex(0);
       }}
       onMouseUp={onMouseUp}
       onBlur={aplicarCambio}
       onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
       className="w-full h-full text-center text-sm font-black text-[var(--color-ink)] outline-none bg-transparent cursor-text focus:bg-[var(--color-border)] rounded-none transition-colors"
    />
  );
};

// 🔥 2. COMPONENTE PRINCIPAL (Receptor)
export const TicketVenta: React.FC<Props> = ({
  selectedIndex = -1,
  colIndex = 0,
  setSelectedIndex,
  setColIndex,
  cart,
  setCart,
  clienteSeleccionado,
  onAbrirElegirCliente,
  onLimpiarCliente,
  updateQuantity,
  updatePrice,
  alternarEscala,
  activeTabIndex,
  heldCarts,
  holdCurrentCart,
  restoreCart,
  onPagar,
  onCotizar,
  onPedido
}) => {

  // CÁLCULO DE TOTALES AUTOMÁTICO
  // 🛠️ Usa item.subtotal (ya redondeado a centavos al agregar/editar cada línea), no
  // price*cantidad recalculado aquí: ese cálculo crudo no estaba redondeado y por errores de
  // punto flotante (ej. ventas por peso) podía mostrar un total distinto al que realmente se
  // cobraba y se guardaba (ej. S/38.88 en pantalla vs S/38.89 cobrado de verdad).
  const total = Math.round(cart.reduce((acc, item) => acc + (Number(item.subtotal) || 0), 0) * 100) / 100;

  return (
    <div 
      id="ticket-container"
      onClick={(e) => {
        // Restaurar el foco al buscador si se hace clic en áreas vacías, para no perder el teclado
        if (e.target === e.currentTarget) {
          const buscador = document.getElementById('buscador-global-pos');
          if (buscador) buscador.focus();
        }
      }}
      className="w-full h-full flex flex-col bg-white border-2 border-[var(--color-ink)] shrink-0 relative overflow-hidden"
    >
      
      {/* ENCABEZADO TICKET CON BOTÓN DE PAUSAR */}
      <div className="bg-[var(--color-ink)] text-white px-3 py-1.5 sm:px-4 flex items-center justify-between shrink-0 border-b-2 border-[var(--color-ink)]">
        <div className="flex flex-col">
          <h2 className="text-sm font-black uppercase tracking-widest flex items-center gap-2 text-[var(--color-accent)]">
            <ShoppingCart size={18} /> Caja Actual
            {clienteSeleccionado?.esMayorista && (
              <span className="bg-amber-400 text-black text-[10px] px-1.5 py-0.5 font-black border border-black" title="Cliente Mayorista">
                ⭐ MAYORISTA
              </span>
            )}
            {clienteSeleccionado?.descuentoPorcentaje != null && clienteSeleccionado.descuentoPorcentaje > 0 && (
              <span className="bg-[var(--color-success)] text-white text-[10px] px-1.5 py-0.5 font-black border border-black" title="Descuento especial de cliente/empresa">
                🏷️ {clienteSeleccionado.descuentoPorcentaje}% DCTO
              </span>
            )}
          </h2>
        </div>
        <div className="flex gap-3">
          <button 
            id="btn-pausar-ticket"
            onClick={holdCurrentCart}
            onKeyDown={flechasCaja('btn-pausar-ticket')}
            disabled={cart.length === 0}
            className="h-7 max-md:h-10 flex items-center justify-center px-3 gap-1 bg-[var(--color-warning)] text-[var(--color-ink)] border-2 border-[var(--color-warning)] hover:bg-white hover:border-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" 
            title="Pausar y Guardar Ticket (Shift+Q)"
          >
            <Pause size={14} fill="currentColor" /> <span className="text-[12px] font-black uppercase">Espera</span>
          </button>
          <button 
            id="btn-vaciar-ticket"
            onClick={() => setCart([])}
            onKeyDown={flechasCaja('btn-vaciar-ticket')}
            className="w-7 h-7 max-md:w-10 max-md:h-10 flex items-center justify-center bg-[var(--color-danger)] text-white border-2 border-[var(--color-danger)] hover:bg-white hover:text-[var(--color-danger)] transition-colors cursor-pointer" 
            title="Vaciar Ticket (Shift+W)"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* NUEVA BARRA: TICKETS EN ESPERA (Aparece solo si hay tickets guardados) */}
      {heldCarts.length > 0 && (
        <div id="held-carts-container" className="bg-[var(--color-bg)] p-2 flex gap-2 overflow-x-auto border-b-2 border-[var(--color-ink)] shrink-0 custom-scrollbar">
          {heldCarts.map((item, i) => {
            const held = Array.isArray(item) ? { cart: item, nombre: `T-${i + 1}` } : item;
            const nombreMostrar = held.nombre || `T-${i + 1}`;
            const count = held.cart?.length || 0;
            return (
              <button 
                key={i} 
                id={`btn-held-${i}`}
                onClick={() => restoreCart(i)}
                className={`border-2 px-2.5 py-1 text-[11px] font-black uppercase flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                  activeTabIndex === i 
                    ? 'bg-[var(--color-accent)] text-[var(--color-ink)] border-[var(--color-ink)] shadow-[3px_3px_0_0_var(--color-ink)] scale-105 animate-pulse-fast'
                    : 'bg-[var(--color-info)] text-white border-[var(--color-ink)] shadow-[2px_2px_0_0_var(--color-ink)] hover:translate-y-[1px] hover:translate-x-[1px] hover:shadow-none'
                }`}
                title="Recuperar Ticket"
              >
                <Play size={10} fill="currentColor" /> {nombreMostrar} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* LISTA DE ITEMS DEL TICKET */}
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white px-2 pb-2 pt-1 flex flex-col relative border-b-2 border-[var(--color-ink)]">
        {/* En celular cada producto va en 2 líneas: estos títulos de columna ya no calzan */}
        <div className="grid max-md:hidden grid-cols-12 gap-2 text-xs font-black text-[var(--color-muted)] uppercase tracking-widest border-b-2 border-[var(--color-border)] pb-1 mb-1">
          <div className="col-span-3 text-center">Cant.</div>
          <div className="col-span-5">Descripción</div>
          <div className="col-span-3 text-right">Subtotal</div>
          <div className="col-span-1 text-center">X</div>
        </div>

        {cart.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-[var(--color-subtle)] opacity-50">
            <ShoppingCart size={32} className="mb-2" />
            <span className="text-[12px] font-black uppercase tracking-widest">Caja libre</span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {cart.map((item, index) => (
              <div
                key={item.id}
                data-fila-ticket="true"
                data-ticket-movil="true"
                {...clicConTeclado(() => {
                  setSelectedIndex(index); // 🛡️ SELECCIÓN AL CLIC EN LA FILA
                  setColIndex(0);
                })}
                className={`grid grid-cols-12 gap-2 text-xs font-bold border-b border-dashed border-[var(--color-line-light)] pb-2 pt-2 items-center px-1 rounded-none transition-colors cursor-pointer ${
                  index === selectedIndex 
                    ? 'bg-[var(--color-surface)]' 
                    : 'bg-transparent'
                }`}
              >
                {/* Ajuste de color dinámico para los textos internos */}
                <div className="hidden">{/* Control visual */}</div>
                
                {/* CONTROLES DE CANTIDAD EDITABLES - RESALTE TÉCNICO (Corregido) */}
                <div data-ticket="cantidad" className={`col-span-3 flex items-center justify-between border-2 h-9 max-md:h-11 overflow-hidden transition-all ${
                  index === selectedIndex && colIndex === 0 && item.unit !== 'CONSUMO'
                    ? 'border-[var(--color-accent)] shadow-[inset_0_0_0_2px_var(--color-accent)] bg-[var(--color-accent-bg)]' 
                    : 'border-[var(--color-ink)] bg-[var(--color-surface)]'
                }`}>
                  {esDecimal(item) ? (
                    <div className="flex-1 flex items-center justify-center h-full bg-[var(--color-info-bg)] hover:bg-[var(--color-info-bg-2)] transition-colors">
                      <InputPeso item={item} updateQuantity={updateQuantity} index={index} setSelectedIndex={setSelectedIndex} setColIndex={setColIndex} />
                    </div>
                  ) : item.unit === 'CONSUMO' ? (
                    <div className="flex-1 flex items-center justify-center h-full bg-[var(--color-bg)]">
                      <span className="text-xs font-black text-[var(--color-subtle)] tracking-widest">---</span>
                    </div>
                  ) : (
                    <>
                      <button onClick={(e) => { e.stopPropagation(); updateQuantity(item.id, item.cartQuantity - 1); }} className="w-7 max-md:w-11 h-full flex items-center justify-center hover:bg-[var(--color-ink)] hover:text-white transition-colors cursor-pointer border-r-2 border-[var(--color-ink)]">
                        <Minus size={14} strokeWidth={4} />
                      </button>
                      <div className="flex-1 flex items-center justify-center h-full bg-[var(--color-info-bg)] hover:bg-[var(--color-info-bg-2)] transition-colors">
                        <InputUnidades item={item} updateQuantity={updateQuantity} index={index} setSelectedIndex={setSelectedIndex} setColIndex={setColIndex} />
                      </div>
                      <button onClick={(e) => { e.stopPropagation(); updateQuantity(item.id, item.cartQuantity + 1); }} className="w-7 max-md:w-11 h-full flex items-center justify-center hover:bg-[var(--color-ink)] hover:text-white transition-colors cursor-pointer border-l-2 border-[var(--color-ink)]">
                        <Plus size={14} strokeWidth={4} />
                      </button>
                    </>
                  )}
                </div>

                <div data-ticket="detalle" className="col-span-5 flex flex-col min-w-0 pr-1 pl-1">
                  <span className="truncate uppercase font-black text-[13px] leading-tight text-[var(--color-ink)]" title={item.name}>{item.name}</span>
                  <div className="flex items-center justify-between gap-1 mt-0.5">
                    {/* 🏷️ PRECIO EDITABLE POR LÍNEA: para bajarle el precio a un cliente puntual
                        (ej. negocio/mayorista) sin tocar el precio general del catálogo. Solo
                        cambia esta venta — updatePrice nunca escribe en la tabla de productos. */}
                    <InputPrecio item={item} updatePrice={updatePrice} index={index} setSelectedIndex={setSelectedIndex} setColIndex={setColIndex} isSelected={index === selectedIndex && colIndex === 1} />
                    {/* Precio por cantidad: botón para apagarlo en esta línea (cobra el precio normal) y volver a prenderlo.
                        Con teclado: → desde el precio y Enter (columna 3 de la línea) */}
                    {!!item.preciosCantidad?.length && item.precioLista === undefined && (() => {
                      const desde = item.escala ?? Math.min(...item.preciosCantidad.map((e) => e.desde));
                      const elegido = index === selectedIndex && colIndex === 3;
                      return (
                        <button
                          id={`btn-escala-${index}`}
                          type="button"
                          tabIndex={-1}
                          {...(item.escala !== undefined ? { 'data-escala': '' } : {})}
                          data-sin-escala={item.sinEscala ? 'true' : undefined}
                          aria-pressed={!item.sinEscala}
                          onClick={(e) => { e.stopPropagation(); setSelectedIndex(index); setColIndex(3); alternarEscala?.(item.id); }}
                          title={item.sinEscala ? `Precio por cantidad APAGADO (cobra el precio normal). Enter: prenderlo` : item.escala !== undefined ? `Precio por cantidad desde ${desde} aplicado. Enter: apagarlo` : `Precio por cantidad desde ${desde} (todavía no llega). Enter: apagarlo`}
                          className={`text-[10px] font-black whitespace-nowrap px-1 py-0.5 border cursor-pointer outline-none ${
                            item.sinEscala ? 'border-[var(--color-border)] text-[var(--color-muted)]'
                              : item.escala !== undefined ? 'border-[var(--color-info)] text-[var(--color-info)] bg-[var(--color-info-bg)]'
                              : 'border-[var(--color-border)] text-[var(--color-info)]'
                          } ${elegido ? 'ring-2 ring-[var(--color-ink)] ring-offset-1' : ''}`}
                        >
                          {item.sinEscala ? <><s>x{desde}+</s> NO</> : item.escala !== undefined ? <>x{desde}+ ✓</> : <>x{desde}+</>}
                        </button>
                      );
                    })()}
                    {item.precioLista !== undefined && (
                      <span data-precio-cambiado className="text-[11px] font-bold text-[var(--color-muted)] line-through whitespace-nowrap" title={`Precio cambiado por ${item.precioCambiadoPor || ''}`}>S/ {formatearMonto(item.precioLista)}</span>
                    )}
                    
                    {/* 🛡️ EVICAMP: STOCK VISIBLE EN LA CAJA ACTUAL */}
                    <span className="text-[10px] font-bold text-[var(--color-muted)] whitespace-nowrap bg-[var(--color-surface)] px-1 py-0.5 rounded-none border border-[var(--color-border)]" title="Stock actual del producto">
                      {item.unit === 'CONSUMO' ? '-' : `STK: ${item.quantity} ${unidadDe(item).corto === 'UND' ? 'UN' : unidadDe(item).corto}`}
                    </span>
                  </div>

                  {/* FASE 6: Control de Serie / IMEI y Garantía */}
                  {item.controlaSeries && (
                    <div className="mt-1 flex items-center gap-1">
                      <span className="text-[9px] font-black uppercase text-amber-800 bg-amber-100 px-1 border border-amber-300 rounded-none shrink-0">
                        SERIE:
                      </span>
                      <input
                        type="text"
                        placeholder="Nº serie / IMEI..."
                        value={item.numeroSerie || ''}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCart(cart.map(it => it.id === item.id ? { ...it, numeroSerie: val } : it));
                        }}
                        className="w-full text-[10px] font-mono px-1 py-0.5 border border-amber-300 bg-amber-50/50 focus:bg-white focus:outline-none focus:border-amber-600 uppercase"
                      />
                    </div>
                  )}
                  {Boolean(item.mesesGarantia && item.mesesGarantia > 0) && (
                    <span className="text-[9px] font-black text-emerald-800 bg-emerald-50 px-1 border border-emerald-300 mt-0.5 inline-block w-fit">
                      🛡️ Garantía: {item.mesesGarantia} {item.mesesGarantia === 1 ? 'mes' : 'meses'}
                    </span>
                  )}
                </div>
                
                <div data-ticket="subtotal" className="col-span-3 text-right text-sm max-md:text-base font-black text-[var(--color-ink)] whitespace-nowrap pl-1">
                  {item.subtotal.toFixed(2)}
                </div>

                {/* BOTÓN ELIMINAR INDIVIDUAL - RESALTE DE ACCIÓN CRÍTICA */}
                <div data-ticket="borrar" className="col-span-1 flex justify-end">
                  <button
                    onClick={(e) => { e.stopPropagation(); updateQuantity(item.id, 0); }}
                    className={`w-7 h-7 max-md:w-11 max-md:h-11 flex items-center justify-center border-2 border-[var(--color-ink)] transition-all cursor-pointer rounded-none ${
                      index === selectedIndex && colIndex === 2
                        ? 'bg-[var(--color-danger)] text-white ring-2 ring-[var(--color-danger)] ring-offset-1 shadow-none scale-125 z-20' 
                        : 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-[2px_2px_0_0_var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-[var(--color-surface)]'
                    }`}
                    title="Eliminar producto"
                  >
                    <Trash2 size={12} strokeWidth={3} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ZONA DE COBRO CON MATEMÁTICAS REALES (MODIFICADA) */}
      <div className="bg-[var(--color-bg)] shrink-0 px-3 py-2 flex flex-col gap-1.5">

        <div className="flex justify-between items-end mt-0">
          <span className="text-xs font-black uppercase tracking-[0.1em] text-[var(--color-ink)]">TOTAL A COBRAR</span>
          <span className="text-2xl sm:text-3xl font-black text-[var(--color-ink)] tracking-tighter leading-none">
            <span className="text-xl">S/</span> {total.toFixed(2)}
          </span>
        </div>
        
        <button 
          id="btn-proceder-pago"
          onClick={(e) => {
            e.currentTarget.blur();
            onPagar();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.stopPropagation(); // Evita que index.tsx lo confunda con borrar fila
            } else if (e.key === 'ArrowDown') {
              e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation();
              irA('btn-pos-cotizacion', 'btn-pos-pedido');
            } else if (e.key === 'ArrowUp' && selectedIndex !== cart.length) {
              // Si se llegó desde otro botón (no bajando por las líneas), ↑ va a la última línea del ticket
              e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation();
              irA(`edit-input-${cart.length - 1}`, `edit-price-${cart.length - 1}`, 'btn-vaciar-ticket', 'btn-pausar-ticket');
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation();
            }
          }}
          disabled={cart.length === 0}
          className={`w-full py-2 border-2 border-[var(--color-ink)] font-black text-sm uppercase tracking-[0.1em] flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[var(--color-accent)] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer ${
            selectedIndex === cart.length 
              ? 'bg-[var(--color-ink)] text-[var(--color-accent)] ring-2 ring-offset-2 ring-[var(--color-ink)]' 
              : 'bg-[var(--color-accent)] text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-[var(--color-accent)]'
          }`}
        >
          <Banknote size={18} /> <span>Proceder al Pago<span className="atajo-teclado"> (F4)</span></span>
        </button>

        <div className="grid grid-cols-2 gap-2 mt-0.5">
          <button
            id="btn-pos-cotizacion"
            type="button"
            onClick={onCotizar}
            onKeyDown={flechasCaja('btn-pos-cotizacion')}
            disabled={cart.length === 0}
            className="py-1.5 max-md:py-2.5 px-2 border-2 border-[var(--color-ink)] bg-white hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[var(--color-accent)] disabled:opacity-50 disabled:cursor-not-allowed font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
            title="Guardar como Cotización / Proforma (F7)"
          >
            <FileText size={13} className="text-blue-600" /> <span>Cotización<span className="atajo-teclado"> (F7)</span></span>
          </button>
          <button
            id="btn-pos-pedido"
            type="button"
            onClick={onPedido}
            onKeyDown={flechasCaja('btn-pos-pedido')}
            disabled={cart.length === 0}
            className="py-1.5 max-md:py-2.5 px-2 border-2 border-[var(--color-ink)] bg-white hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[var(--color-accent)] disabled:opacity-50 disabled:cursor-not-allowed font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
            title="Guardar como Pedido por Encargo (F8)"
          >
            <Package size={13} className="text-amber-600" /> <span>Pedido<span className="atajo-teclado"> (F8)</span></span>
          </button>
        </div>
      </div>
    </div>
  );
};