// En celular, las tablas de las secciones se ven como fichas (etiqueta | dato).
// Pone el texto de cada <th> como etiqueta de su <td>.

const ETIQUETA = 'data-etiqueta-movil';
const MARCA = 'data-tabla-movil';

// 17/12/2026 (dueño: «sí quiero» todas en tarjetas): TODAS las tablas de las secciones (dentro de <main>) con
// cabecera se ven como fichas en celular. Se excluyen Salidas (ya tiene su propia vista) y las marcadas data-sin-fichas.
// Solo cambia en celular (el CSS de fichas está dentro de @media max-width 767px); en PC la tabla queda igual.
function tablasArregladas(): HTMLTableElement[] {
  return Array.from(document.querySelectorAll<HTMLTableElement>('main table'))
    .filter((t) => !t.closest('#tabla-salidas-lista') && !t.hasAttribute('data-sin-fichas') && !!t.querySelector('thead th'));
}

function etiquetarTabla(tabla: HTMLTableElement) {
  const cabeceras = Array.from(tabla.querySelectorAll('thead th'))
    .map((th) => (th.textContent || '').replace(/\s+/g, ' ').trim());
  // Se guardan también las cabeceras vacías: si se quitaran, las etiquetas se correrían de columna
  if (!cabeceras.some(Boolean)) return;

  tabla.setAttribute(MARCA, 'true');

  tabla.querySelectorAll('tbody tr').forEach((fila) => {
    let indice = 0;
    Array.from(fila.children).forEach((celda) => {
      if (!(celda instanceof HTMLTableCellElement)) return;
      const span = Math.max(1, celda.colSpan || 1);
      if (span === 1) {
        const etiqueta = cabeceras[indice];
        if (etiqueta) celda.setAttribute(ETIQUETA, etiqueta);
      }
      indice += span;
    });
  });
}

function etiquetarTodo() {
  tablasArregladas().forEach(etiquetarTabla);
}

export function instalarTablasMovil() {
  if (typeof document === 'undefined') return;

  etiquetarTodo();

  let pendiente = false;
  const programar = () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => {
      pendiente = false;
      etiquetarTodo();
    });
  };

  const observador = new MutationObserver(programar);
  observador.observe(document.body, { childList: true, subtree: true });
}
