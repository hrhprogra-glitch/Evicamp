import React, { useState } from 'react';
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
  const [pickerAbierto, setPickerAbierto] = useState(false);

  // 29/11/2026: las flechas ya no cambian la moneda. Antes el foco quedaba atrapado en el
  // selector y no se podía seguir subiendo/bajando por el formulario con el teclado.
  // Ahora van al campo vecino (arriba/izquierda → anterior, abajo/derecha → siguiente).
  // Para cambiar de moneda: Enter o Espacio abre la lista, flechas eligen, Enter confirma.
  const moverVecino = (e: React.KeyboardEvent<HTMLElement>, paso: -1 | 1) => {
    const actual = e.currentTarget as HTMLElement;
    const raiz = actual.closest('[role="dialog"]') || document;
    const enfocables = Array.from(
      raiz.querySelectorAll<HTMLElement>('input:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex="0"]:not([disabled])'),
    ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
    const i = enfocables.indexOf(actual);
    const destino = enfocables[i + paso];
    e.preventDefault();
    e.stopPropagation();
    if (destino) {
      destino.focus();
      if (destino instanceof HTMLInputElement) destino.select?.();
    }
  };

  const teclas = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      setPickerAbierto(false);
      return;
    }
    if (e.key === 'Tab') {
      setPickerAbierto(false);
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (pickerAbierto) return; // la lista nativa se recorre sola con las flechas
      moverVecino(e, e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.currentTarget instanceof HTMLSelectElement) {
      e.preventDefault();
      e.stopPropagation();
      setPickerAbierto(true);
      try { e.currentTarget.showPicker?.(); } catch { setPickerAbierto(false); }
    }
    onKeyDown?.(e);
  };

  const cerrarLista = () => setPickerAbierto(false);

  const nombre = etiqueta ? `Moneda del precio de ${etiqueta}` : 'Moneda del precio';
  const ayuda = `${nombre}. Enter abre la lista, flechas eligen, Enter confirma; flechas fuera de la lista van al campo vecino.`;

  return (
    <div className="flex items-center gap-1.5 shrink-0" data-selector-moneda={id}>
      <select
        id={id}
        data-nav={dataNavMoneda}
        aria-label={ayuda}
        title={ayuda}
        value={moneda}
        disabled={deshabilitado}
        onChange={(e) => { cerrarLista(); onMoneda(e.target.value as MonedaPrecio); }}
        onBlur={cerrarLista}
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
