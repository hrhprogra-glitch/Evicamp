// 10/12/2026 (dueño): «un producto debe poder estar en más de una categoría» (ej. CODO y ACCESORIOS PVC).
// Campo de la ficha del producto: etiquetas con las categorías extra + buscador desplegable de las existentes.
// Teclado (igual que el buscador de herramientas): la lista se abre al escribir o con Enter; ↓↑ eligen;
// Enter agrega la marcada (o la escrita si existe tal cual); Esc cierra solo la lista; Retroceso con el campo
// vacío quita la última. Con la lista cerrada, ↑ vuelve al SKU y ↓ baja a la foto.
import React, { useMemo, useState } from 'react';
import { Tags, X } from 'lucide-react';
import { avisar } from '../../../utils/dialogos';

interface Props {
  categorias: string[];
  principal: string;
  valor: string[];
  onCambiar: (lista: string[]) => void;
}

export const OtrasCategorias: React.FC<Props> = ({ categorias, principal, valor, onCambiar }) => {
  const [texto, setTexto] = useState('');
  const [abierta, setAbierta] = useState(false);
  const [idx, setIdx] = useState(-1);
  const principalU = (principal || '').trim().toUpperCase();

  const opciones = useMemo(() => {
    const q = texto.trim().toUpperCase();
    return categorias
      .filter((c) => c && c !== principalU && !valor.includes(c))
      .filter((c) => !q || c.includes(q))
      .slice(0, 50);
  }, [categorias, principalU, valor, texto]);

  const agregar = (cat: string) => {
    const c = cat.trim().toUpperCase();
    if (!c || c === principalU || valor.includes(c)) return;
    onCambiar([...valor, c]);
    setTexto('');
    setIdx(-1);
    setAbierta(false);
  };

  const alTeclear = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (abierta && opciones.length > 0) { setIdx((i) => Math.min(i + 1, opciones.length - 1)); return; }
      (document.getElementById('btn-subir-local-producto') || document.getElementById('input-buscar-foto-producto'))?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (abierta && idx >= 0) { setIdx((i) => i - 1); return; }
      setAbierta(false);
      document.getElementById('input-codigo-producto')?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (abierta && idx >= 0 && opciones[idx]) { agregar(opciones[idx]); return; }
      if (!abierta && !texto.trim()) { setIdx(-1); setAbierta(true); return; }
      const exacta = categorias.find((c) => c === texto.trim().toUpperCase());
      if (exacta) { agregar(exacta); return; }
      setAbierta(false);
      if (texto.trim()) void avisar(`La categoría «${texto.trim().toUpperCase()}» no existe. Créala primero en el campo Categoría o elige una de la lista.`);
    } else if (e.key === 'Escape' && abierta) {
      e.preventDefault();
      setAbierta(false);
    } else if (e.key === 'Backspace' && !texto && valor.length > 0) {
      onCambiar(valor.slice(0, -1));
    }
  };

  return (
    <div className="md:col-span-2 space-y-1.5" data-otras-categorias="true" data-lista-abierta={abierta ? 'true' : 'false'}>
      <label htmlFor="input-otras-categorias-producto" className="flex items-center gap-1.5 text-xs font-black text-[var(--color-ink)] uppercase tracking-wider">
        <Tags size={13} className="text-[var(--color-muted)]" /> Otras categorías
        <span className="normal-case font-semibold text-[10.5px] text-[var(--color-muted)] tracking-normal">· Opcional: el producto también aparece en estas</span>
      </label>
      <div className="relative">
        <div className="flex flex-wrap items-center gap-1.5 border-2 border-[#CBD5E1] bg-[var(--color-surface)] p-1.5 min-h-[44px] focus-within:border-[var(--color-success)]">
          {valor.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 bg-[var(--color-ink)] text-white text-[10px] font-black uppercase px-2 py-1">
              {c}
              <button type="button" tabIndex={-1} title={`Quitar ${c}`} aria-label={`Quitar ${c}`}
                onClick={() => onCambiar(valor.filter((x) => x !== c))}
                className="hover:text-red-300 cursor-pointer"><X size={12} /></button>
            </span>
          ))}
          <input id="input-otras-categorias-producto" type="text" autoComplete="off" spellCheck={false}
            value={texto} placeholder={valor.length ? 'AGREGAR OTRA…' : 'BUSCAR CATEGORÍA PARA AGREGAR…'}
            role="combobox" aria-expanded={abierta} aria-controls="lista-otras-categorias"
            onChange={(e) => { setTexto(e.target.value.toUpperCase()); setAbierta(true); setIdx(-1); }}
            onBlur={() => window.setTimeout(() => setAbierta(false), 150)}
            onKeyDown={alTeclear}
            className="flex-1 min-w-[160px] bg-transparent p-1 text-xs font-black text-[var(--color-ink)] uppercase outline-none" />
        </div>
        {abierta && (
          <div id="lista-otras-categorias" role="listbox"
            className="absolute top-full left-0 right-0 mt-1 bg-[var(--color-surface)] border-2 border-[var(--color-ink)] z-50 max-h-56 overflow-y-auto custom-scrollbar">
            {opciones.length === 0 && <div className="p-3 text-[11px] font-bold text-[var(--color-muted)] uppercase">No hay más categorías con ese nombre</div>}
            {opciones.map((c, i) => (
              <button key={c} id={`opcion-otra-categoria-${i}`} type="button" role="option" aria-selected={i === idx} tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()} onClick={() => agregar(c)}
                className={`w-full text-left p-2.5 text-xs font-black uppercase border-b border-[#E2E8F0] last:border-0 cursor-pointer ${i === idx ? 'bg-[#1E293B] text-white' : 'bg-white text-[var(--color-ink)] hover:bg-[#1E293B] hover:text-white'}`}>
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
