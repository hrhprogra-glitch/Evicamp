import React from 'react';
import {
  MONEDAS_PRECIO,
  esOtraMoneda,
  etiquetaTipoCambio,
  simboloMonedaPrecio,
  type MonedaPrecio,
} from '../utils/monedaPrecio';

// Selector compacto que se pone al lado de los campos de precio.
// La app sigue guardando y mostrando soles; aquí solo se elige la moneda
// en que el dueño escribe el precio y el cambio de ese momento.

type Props = {
  id: string;
  moneda: MonedaPrecio;
  cambio: string;
  onMoneda: (moneda: MonedaPrecio) => void;
  onCambio: (cambio: string) => void;
  deshabilitado?: boolean;
  compacto?: boolean;
  soloSimbolo?: boolean;
  claseControl?: string;
  anchoMoneda?: string;
  anchoCambio?: string;
  dataNavMoneda?: string;
  dataNavCambio?: string;
  etiqueta?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void;
};

const BASE = 'bg-[var(--color-surface)] border-2 border-[#CBD5E1] p-2 text-xs font-black text-[var(--color-ink)] uppercase outline-none focus:border-[var(--color-success)] focus:ring-2 focus:ring-[var(--color-success)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

export const SelectorMonedaPrecio: React.FC<Props> = ({
  id,
  moneda,
  cambio,
  onMoneda,
  onCambio,
  deshabilitado = false,
  compacto = false,
  soloSimbolo = false,
  claseControl = BASE,
  anchoMoneda = 'w-[88px]',
  anchoCambio = 'w-[84px]',
  dataNavMoneda,
  dataNavCambio,
  etiqueta,
  onKeyDown,
}) => {
  const teclas = (e: React.KeyboardEvent<HTMLElement>) => {
    // Las flechas cambian la moneda o el tipo de cambio; no deben mover la grilla del modal.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.stopPropagation();
    if (e.currentTarget instanceof HTMLSelectElement && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      // En algunos navegadores (y en las pruebas automáticas) el <select> cerrado no cambia con las flechas.
      // Lo hacemos nosotros para que Soles → Dólar → Euro → Yen funcione siempre con teclado.
      e.preventDefault();
      const actual = MONEDAS_PRECIO.findIndex((m) => m.codigo === moneda);
      const paso = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      const siguiente = (actual + paso + MONEDAS_PRECIO.length) % MONEDAS_PRECIO.length;
      onMoneda(MONEDAS_PRECIO[siguiente].codigo);
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.currentTarget instanceof HTMLSelectElement) {
      e.preventDefault();
      e.stopPropagation();
      try { e.currentTarget.showPicker?.(); } catch { /* sin showPicker */ }
    }
    onKeyDown?.(e);
  };

  const nombre = etiqueta ? `Moneda del precio de ${etiqueta}` : 'Moneda del precio';

  return (
    <div className="flex items-center gap-1.5 shrink-0" data-selector-moneda={id}>
      <select
        id={id}
        data-nav={dataNavMoneda}
        aria-label={nombre}
        title={nombre}
        value={moneda}
        disabled={deshabilitado}
        onChange={(e) => onMoneda(e.target.value as MonedaPrecio)}
        onKeyDown={teclas}
        className={`${claseControl} ${anchoMoneda} cursor-pointer`}
      >
        {MONEDAS_PRECIO.map((m) => (
          <option key={m.codigo} value={m.codigo}>{soloSimbolo ? m.simbolo : `${m.simbolo} ${m.nombre}`}</option>
        ))}
      </select>

      {esOtraMoneda(moneda) && (
        <>
          {!compacto && (
            <span className="text-[10px] font-bold text-[var(--color-muted)] whitespace-nowrap">
              1 {simboloMonedaPrecio(moneda)} =
            </span>
          )}
          <input
            id={`${id}-cambio`}
            data-nav={dataNavCambio}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            autoComplete="off"
            aria-label={etiquetaTipoCambio(moneda)}
            title={etiquetaTipoCambio(moneda)}
            placeholder={compacto ? 'a S/' : '¿cuántos soles?'}
            value={cambio}
            disabled={deshabilitado}
            onChange={(e) => onCambio(e.target.value)}
            onKeyDown={teclas}
            className={`${claseControl} ${anchoCambio}`}
          />
          {!compacto && <span className="text-[10px] font-bold text-[var(--color-muted)]">S/</span>}
        </>
      )}
    </div>
  );
};

export default SelectorMonedaPrecio;
