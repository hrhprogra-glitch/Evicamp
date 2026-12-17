import React, { useState, useEffect } from 'react';
import { filaEnMedio } from '../../../utils/flechasEspaciales';
import { BOTONES_INVENTARIO } from '../tecladoInventario';
import { Search, X, FilterX } from 'lucide-react';
import { BotonEscanerCelular } from '../../../components/BotonEscanerCelular';

interface Props {
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  matchCount: number;
  categorias: string[];
  filtroCategoria: string;
  setFiltroCategoria: (val: string) => void;
  filtroEstado: string;
  setFiltroEstado: (val: string) => void;
  filtroOrden: string;
  setFiltroOrden: (val: string) => void;
  onClearFilters: () => void;
}

export const FiltrosInventario: React.FC<Props> = ({ 
  searchQuery, setSearchQuery, matchCount,
  categorias, filtroCategoria, setFiltroCategoria,
  filtroEstado, setFiltroEstado,
  filtroOrden, setFiltroOrden, onClearFilters
}) => {
  // === NUEVO: ESTADO LOCAL Y DEBOUNCE PARA VELOCIDAD EXTREMA ===
  const [localQuery, setLocalQuery] = useState(searchQuery);

  // Sincronizar si los filtros se limpian desde afuera
  useEffect(() => {
    setLocalQuery(searchQuery);
  }, [searchQuery]);

  // Esperar 300ms después de que el usuario deje de teclear para procesar la búsqueda
  useEffect(() => {
    if (localQuery === searchQuery) return;
    const timer = setTimeout(() => {
      setSearchQuery(localQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [localQuery, searchQuery, setSearchQuery]);
  const focusPrimerRegistro = () => {
    const visibleRows = Array.from(document.querySelectorAll('div[data-row="true"][role="button"]'))
      .filter((el): el is HTMLElement => {
        const htmlEl = el as HTMLElement;
        return !htmlEl.closest('.hidden');
      });
    const firstRow = visibleRows[0];
    if (firstRow) {
      firstRow.focus();
      firstRow.scrollIntoView({ block: 'nearest' });
    }
  };

  const focusPaginacionInventario = () => {
    // La paginación es de Productos: en la vista Lotes está escondida y no se puede enfocar
    const visible = (el: HTMLElement | null) => (el && !el.closest('.hidden') && el.offsetParent !== null ? el : null);
    const btnPrev = visible(document.getElementById('btn-pag-prev-inventario')) || visible(document.getElementById('btn-pag-prev-lotes'));
    const btnNext = visible(document.getElementById('btn-pag-next-inventario')) || visible(document.getElementById('btn-pag-next-lotes'));
    if (btnPrev && btnPrev.getAttribute('aria-disabled') !== 'true') {
      btnPrev.focus();
    } else if (btnNext) {
      btnNext.focus();
    } else if (btnPrev) {
      btnPrev.focus();
    } else {
      focusPrimerRegistro();
    }
  };

  return (
    <div className="flex flex-col xl:flex-row gap-3 sm:gap-4 shrink-0 items-stretch xl:items-center justify-between">

      {/* BARRA DE BÚSQUEDA (Toma el espacio restante; en columna no usa flex-1 porque perdería su alto) */}
      <div id="caja-buscador-inventario" className="w-full xl:flex-1 h-12 sm:h-14 shrink-0 flex border border-[var(--color-border)] bg-[var(--color-surface)] focus-within:border-[var(--color-ink)] focus-within:ring-2 focus-within:ring-[var(--color-ink)] transition-all group shadow-sm">
        <div className="w-12 sm:w-14 h-full flex items-center justify-center bg-[var(--color-bg-2)] border-r border-[var(--color-border)] text-[var(--color-muted)] group-focus-within:bg-[var(--color-ink)] group-focus-within:text-[var(--color-success)] group-focus-within:border-[var(--color-ink)] transition-colors shrink-0">
          <Search size={18} />
        </div>
        <div className="flex-1 relative h-full flex items-center">
          <input 
            id="buscador-global-inventario"
            type="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            name="search_inventario_no_history"
            data-lpignore="true"
            data-form-type="other"
            placeholder="ESCANEAR BARCODE O BUSCAR POR NOMBRE / CÓDIGO..."
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                focusPaginacionInventario();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();
                const btnTabLotes = document.getElementById('btn-tab-lotes');
                const btnTabProductos = document.getElementById('btn-tab-productos');
                const pestana = btnTabLotes && btnTabLotes.classList.contains('bg-[var(--color-ink)]') ? btnTabLotes
                  : btnTabProductos && btnTabProductos.classList.contains('bg-[var(--color-ink)]') ? btnTabProductos : null;
                const medio = filaEnMedio(e.currentTarget, pestana, BOTONES_INVENTARIO);
                if (medio) medio.focus();
                else if (pestana) pestana.focus();
                else document.getElementById('btn-nuevo-producto')?.focus();
              } else if (e.key === 'ArrowRight') {
                const input = e.currentTarget;
                if (input.selectionStart === input.value.length) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (localQuery) {
                    document.getElementById('btn-borrar-buscador-inventario')?.focus();
                  } else {
                    document.getElementById('filtro-categoria-inventario')?.focus();
                  }
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setLocalQuery('');
                setSearchQuery('');
              }
            }}
            className={`w-full h-full pl-3 sm:pl-4 ${localQuery ? 'pr-32' : 'pr-3'} bg-transparent font-black text-xs uppercase outline-none text-[var(--color-ink)] placeholder:text-[#CBD5E1]`}
          />
          {localQuery && (
            <div className="absolute right-2 flex items-center gap-2">
              <div className="flex items-center border border-[var(--color-success)] bg-[var(--color-ink)] px-2 h-8">
                <div className="w-1.5 h-1.5 bg-[var(--color-success)] animate-pulse mr-2"></div>
                <span className="text-[9px] font-black text-[var(--color-success)] tracking-widest leading-none">
                  {matchCount} MATCH
                </span>
              </div>
              <button 
                id="btn-borrar-buscador-inventario"
                type="button"
                title="Borrar búsqueda"
                onClick={() => {
                  setLocalQuery('');
                  setSearchQuery('');
                  document.getElementById('buscador-global-inventario')?.focus();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setLocalQuery('');
                    setSearchQuery('');
                    document.getElementById('buscador-global-inventario')?.focus();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    const inp = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
                    if (inp) {
                      inp.focus();
                      inp.setSelectionRange(inp.value.length, inp.value.length);
                    }
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    document.getElementById('filtro-categoria-inventario')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.stopPropagation();
                    focusPaginacionInventario();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                    const btnTabLotes = document.getElementById('btn-tab-lotes');
                    const btnTabProductos = document.getElementById('btn-tab-productos');
                    const pestana = btnTabLotes && btnTabLotes.classList.contains('bg-[var(--color-ink)]') ? btnTabLotes
                      : btnTabProductos && btnTabProductos.classList.contains('bg-[var(--color-ink)]') ? btnTabProductos : null;
                    const medio = filaEnMedio(e.currentTarget, pestana, BOTONES_INVENTARIO);
                    if (medio) medio.focus();
                    else if (pestana) pestana.focus();
                    else document.getElementById('btn-nuevo-producto')?.focus();
                  }
                }}
                className="buscador-sobrio__borrar"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>
        <BotonEscanerCelular
          id="btn-escaner-inventario"
          variante="sobrio"
          onScan={(codigo) => {
            setLocalQuery(codigo);
            setSearchQuery(codigo);
          }}
          titulo="Escanear código de barras para buscar en inventario"
        />
      </div>

      {/* BLOQUE DE FILTROS Y ORDENAMIENTO (A la derecha) */}
      <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto max-sm:[&>*:not(.boton-limpiar)]:flex-1 max-sm:[&>*:not(.boton-limpiar)]:basis-[40%] max-sm:[&>*:not(.boton-limpiar)]:min-w-0">
        
        {/* SELECT CATEGORÍA */}
        <select 
          id="filtro-categoria-inventario"
          value={filtroCategoria}
          onChange={(e) => setFiltroCategoria(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('btn-nuevo-producto')?.focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              focusPaginacionInventario();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
              if (localQuery) {
                document.getElementById('btn-borrar-buscador-inventario')?.focus();
              } else {
                document.getElementById('buscador-global-inventario')?.focus();
              }
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('filtro-estado-inventario')?.focus();
            }
          }}
          className="h-11 sm:h-14 w-full sm:w-auto min-w-0 bg-[var(--color-surface)] border border-[#E2E8F0] text-[10px] font-bold text-[var(--color-ink)] uppercase px-3 outline-none focus:border-[var(--color-success)] focus:ring-1 focus:ring-[var(--color-success)] transition-colors cursor-pointer"
        >
          <option value="">Todas las Categorías</option>
          {categorias.map((cat, i) => (
            <option key={`${cat}-${i}`} value={cat}>{cat}</option>
          ))}
        </select>

        {/* SELECT ESTADO */}
        <select 
          id="filtro-estado-inventario"
          value={filtroEstado}
          onChange={(e) => setFiltroEstado(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('btn-ingresar-lote')?.focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              focusPaginacionInventario();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('filtro-categoria-inventario')?.focus();
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('filtro-orden-inventario')?.focus();
            }
          }}
          className="h-11 sm:h-14 w-full sm:w-auto min-w-0 bg-[var(--color-surface)] border border-[#E2E8F0] text-[10px] font-bold text-[var(--color-ink)] uppercase px-3 outline-none focus:border-[var(--color-success)] focus:ring-1 focus:ring-[var(--color-success)] transition-colors cursor-pointer"
        >
          <option value="">Todos los Estados</option>
          <option value="CON_STOCK">Con Stock General</option>
          <option value="CRITICO">Nivel Crítico</option>
          <option value="SIN_STOCK">Agotados (0 Stock)</option>
          {/* Vencimientos (fase 2.3): solo lotes con stock y con fecha (src/utils/vencimiento.ts) */}
          <option value="VENCIDOS">Vencidos</option>
          <option value="POR_VENCER">Vencen en 30 días</option>
          {/* Fase 2.4: con stock y sin ninguna venta en 30 días */}
          <option value="SIN_VENTAS">Sin ventas (30 días)</option>
        </select>

        {/* SELECT ORDENAMIENTO */}
        <select 
          id="filtro-orden-inventario"
          value={filtroOrden}
          onChange={(e) => setFiltroOrden(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('btn-proveedores')?.focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              focusPaginacionInventario();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('filtro-estado-inventario')?.focus();
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              document.getElementById('btn-limpiar-filtros-inventario')?.focus();
            }
          }}
          className="h-11 sm:h-14 w-full sm:w-auto min-w-0 bg-[var(--color-surface)] border border-[#E2E8F0] text-[10px] font-bold text-[var(--color-ink)] uppercase px-3 outline-none focus:border-[var(--color-success)] focus:ring-1 focus:ring-[var(--color-success)] transition-colors cursor-pointer"
        >
          <option value="RECIENTES">Más Recientes (Nuevos)</option>
          <option value="NOMBRE_ASC">Nombre (A - Z)</option>
          <option value="NOMBRE_DESC">Nombre (Z - A)</option>
          <option value="STOCK_DESC">Mayor Stock</option>
          <option value="STOCK_ASC">Menor Stock</option>
          <option value="PRECIO_DESC">Mayor Precio</option>
          <option value="PRECIO_ASC">Menor Precio</option>
          <option value="PLATA_PARADA">Más plata parada</option>
        </select>

        {/* BOTÓN LIMPIAR FILTROS */}
        <button 
          id="btn-limpiar-filtros-inventario"
          onClick={onClearFilters}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              document.getElementById('btn-proveedores')?.focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              focusPaginacionInventario();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              document.getElementById('filtro-orden-inventario')?.focus();
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              focusPaginacionInventario();
            }
          }}
          title="Limpiar todos los filtros"
          className="boton-limpiar h-11 sm:h-14 px-4 flex items-center justify-center border border-[var(--color-border)] bg-[var(--color-bg-2)] text-[var(--color-muted)] hover:bg-[var(--color-ink)] hover:text-white hover:border-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ink)] transition-all cursor-pointer"
        >
          <FilterX size={16} />
        </button>
      </div>

    </div>
  );
};