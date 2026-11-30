// Comprueba por HTTP que el bundle servido contiene el arreglo de Salidas para PC pequeña.
// No necesita login, SSH ni puppeteer (solo fetch). Uso: node ai-scripts/pruebas/verificar-bundles-salidas.mjs [sitio...]
const URLS = {
  nego: 'https://nego.siumax.duckdns.org',
  ecosistema: 'https://ecosistema123.duckdns.org',
  evicamp: 'https://evicamp.duckdns.org',
};
const sitios = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(URLS);
let ok = 0, fallos = 0;
const comprobar = (nombre, condicion, detalle = '') => {
  if (condicion) { ok++; console.log(`  OK  ${nombre}`); }
  else { fallos++; console.log(`  FALLO ${nombre}${detalle ? ` · ${detalle}` : ''}`); }
};

for (const sitio of sitios) {
  if (!URLS[sitio]) { console.log(`  FALLO ${sitio}: sitio desconocido`); fallos++; continue; }
  console.log(`\n=== ${sitio} ===`);
  const html = await (await fetch(URLS[sitio], { cache: 'no-store' })).text();
  const bundles = [...html.matchAll(/(?:src|href)="(\/assets\/[^" ]+\.(?:js|css))"/g)].map((m) => m[1]);
  const js = bundles.find((b) => /index-.*\.js$/.test(b));
  const css = bundles.find((b) => /index-.*\.css$/.test(b));
  console.log(`  bundles: ${js || '?'} / ${css || '?'}`);
  comprobar(`${sitio}: index.html trae JS y CSS`, !!js && !!css);
  if (!js || !css) continue;
  const jsTxt = await (await fetch(URLS[sitio] + js, { cache: 'no-store' })).text();
  const cssTxt = await (await fetch(URLS[sitio] + css, { cache: 'no-store' })).text();
  comprobar(`${sitio}: el JS trae la lista adaptable`, jsTxt.includes('tabla-salidas-scroll') && jsTxt.includes('data-etiqueta'));
  comprobar(`${sitio}: el CSS trae la tabla compacta y las tarjetas`, cssTxt.includes('tabla-salidas-scroll') && cssTxt.includes('1101px'));
  comprobar(`${sitio}: ya no está el ancho fijo de 1080 px`, !jsTxt.includes('min-w-\\[1080px\\]'));
  comprobar(`${sitio}: el JS trae el botón TUBO/M del buscador`, jsTxt.includes('btn-unidad-busqueda-salida'));
  comprobar(`${sitio}: el JS trae Descargar y el visor de Compras`, jsTxt.includes('btn-detalle-descargar-') && jsTxt.includes('btn-visor-cerrar'));
  comprobar(`${sitio}: el JS trae Importar en Nueva lista y el cartel de adjuntado`,
    jsTxt.includes('btn-importar-compra') && jsTxt.includes('estado-adjuntos') && jsTxt.includes('Importar de nuevo'));
  comprobar(`${sitio}: el JS trae Dirección/Ubicación en una línea`, jsTxt.includes('min-w-0 flex-1 truncate'));
  // «Cancelar (Esc)» sigue existiendo en OTROS modales del bundle; solo miramos el trozo del botón nuevo.
  const iEspera = jsTxt.indexOf('btn-guardar-y-otra-salida');
  comprobar(`${sitio}: el JS trae el botón «Espera» al lado de la X`,
    iEspera >= 0 && /espera/i.test(jsTxt.slice(iEspera, iEspera + 900))
      && jsTxt.slice(iEspera, iEspera + 900).includes('btn-cerrar-modal-nueva-salida'));
  comprobar(`${sitio}: el JS limpia el JSON de dirección`, jsTxt.includes('codigo_postal') && jsTxt.includes('calle2'));
  // 28/11/2026: en Compras el desplegable tapaba la cantidad de los productos en metros.
  // Buscar `id:"..."`: el id suelto aparece antes en referencias de foco y al final en el botón Quitar.
  const iCompras = jsTxt.indexOf('id:"btn-importar-compra"');
  const antesCompras = jsTxt.slice(iCompras - 600, iCompras);
  const despuesCompras = jsTxt.slice(iCompras, iCompras + 1600);
  comprobar(`${sitio}: el JS trae la columna Pedir ancha y los 3 botones en una fila`,
    iCompras >= 0 && jsTxt.includes('p-2 w-56') && antesCompras.includes('flex items-center gap-2 shrink-0')
      && despuesCompras.includes('btn-guardar-compra') && despuesCompras.includes('btn-quitar-importado-compra'));
  // 28/11/2026: selector de moneda (PEN/USD/EUR/JPY) junto a los precios.
  comprobar(`${sitio}: el JS trae el selector de moneda y su campo de cambio`,
    jsTxt.includes('data-selector-moneda') && jsTxt.includes('-cambio')
      && ['PEN', 'USD', 'EUR', 'JPY'].every((m) => jsTxt.includes(`codigo:"${m}"`)));
  // 29/11/2026: las flechas ya no atrapan el foco y Recibir muestra el rollo y su precio.
  comprobar(`${sitio}: el JS trae las flechas que salen y el rollo al recibir`,
    jsTxt.includes('campo vecino') && jsTxt.includes('data-presentacion-recibir')
      && jsTxt.includes('data-llegado-unidades') && jsTxt.includes('data-costo-presentacion'));
  // 29/11/2026: detalle del pedido a 1024 px (el dinero ya se muestra con 2 decimales, ver check siguiente).
  comprobar(`${sitio}: el JS trae el pedido ancho`,
    jsTxt.includes('ancho:"max-w-5xl",titulo:`Pedido #'));
  // 29/11/2026: el dinero se muestra con 2 decimales y el precio se da por presentación (precio del rollo).
  // 30/11/2026: se actualiza el hash al bundle del motor de búsqueda fluido (mismos marcadores de dinero).
  comprobar(`${sitio}: el JS es el bundle nuevo con el dinero en 2 decimales`,
    js === '/assets/index-IKwH3v8-.js' && jsTxt.includes('maximumFractionDigits:2')
      && !jsTxt.includes('step:"0.0001"'));
  // 29/11/2026: al recibir con el filtro PENDIENTES, la compra recién recibida sigue visible (pasa a "Todas").
  comprobar(`${sitio}: el JS trae el arreglo de la compra que desaparecía al recibir`,
    jsTxt.includes('==="PENDIENTE"?"TODAS":'));
  // 29/11/2026: el service worker pide JS/CSS al servidor antes que a la copia guardada,
  // para no quedarse con la versión anterior del sistema. Sin internet sigue usando la copia.
  const swTxt = await (await fetch(`${URLS[sitio]}/sw.js`, { cache: 'no-store' })).text();
  const alServidor = (swTxt.match(/conLimite\(fetch\(req\), ESPERA_MAXIMA_MS\)/g) || []).length;
  comprobar(`${sitio}: el SW trae lo nuevo primero y la copia solo sin internet`,
    swTxt.includes('primero el servidor, para ver siempre la versión nueva')
      && alServidor >= 2 && swTxt.includes('.catch(() => caches.match(req)'));
}

console.log(`\nRESULTADO: ${ok} OK, ${fallos} fallos`);
process.exitCode = fallos ? 1 : 0;
