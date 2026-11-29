// Prueba en localhost de la moneda al escribir precios (28/11/2026), con datos falsos y SIN escribir en la base.
// Cubre: Producto (PVP, mayorista, escalas y presentaciones), Compras (costo unitario al armar y al recibir)
// y Lotes (costo de compra). Todo se intercepta: las respuestas son falsas y se revisa lo que se enviaría.
// Uso: node herramientas-pruebas/verificar-monedas-precio-localhost.mjs [url]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');
process.loadEnvFile('E:/Programacion/siumax/.env.vps');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.argv[2] || 'http://localhost:5173';

const PERMISOS = {
  inventario_ver: true, almacen_ver_stock: true, almacen_ingresar_lotes: true,
  almacen_crear_editar_productos: true, almacen_editar: true, almacen_eliminar_productos: true,
  almacen_modificar_precios: true, almacen_registrar_mermas: true,
  compras_recibir: true, compras_enviar: true, configuracion_ver: true, salidas_ver: true, pos: true,
};
const EMPLEADO = { id: 990001, nombre: 'ADMIN PRUEBA IA', email: 'admin@prueba-ia.local', rol: 'admin', permisos: PERMISOS };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
const responder = (req, opciones) => req.respond({ ...opciones, headers: { ...CORS, ...(opciones.headers || {}) } });
const objetoOLista = (req, fila) => /vnd\.pgrst\.object/.test(String(req.headers().accept || '')) ? fila : [fila];

const producto = {
  id: 990150, name: 'MANGUERA PRUEBA IA', code: 'MANG-IA', barcode: '', unit: 'M', quantity: 50,
  cost_price: 5, price: 8, min_stock: 5, category: 'GENERAL', image_path: '', is_active: 1,
  presentaciones: [{ unidad: 'CAJA', factor: 12, precio: 0 }, { unidad: 'ROLLO', factor: 100, precio: 50 }],
};
const compraPendiente = {
  id: 800038, provider_id: null, proveedor: 'FERRETERA APU S.A.C', estado: 'PENDIENTE', notas: '',
  autor: 'PRUEBA IA', created_at: '2026-11-28T10:00:00.000Z',
  compras_detalle: [{ id: 990099, product_id: '990150', product_name: 'MANGUERA PRUEBA IA', cantidad: 2, costo_unit: 75, batch_id: null }],
  archivos: null,
};
// Pedido ya recibido con costo con 4 decimales: 100 M x S/ 4.7116 = S/ 471.16 (caso de la captura del dueño 29/11).
const compraRecibida = {
  id: 800037, provider_id: null, proveedor: 'PROMAHIL S.A.C', estado: 'RECIBIDO', notas: '',
  autor: 'PRUEBA IA', created_at: '2026-11-29T10:00:00.000Z', recibido_at: '2026-11-29T11:00:00.000Z',
  recibido_por: 'Billy', documento: 'F001-1',
  compras_detalle: [{
    id: 990098, product_id: '990150', product_name: 'CABLE VULCANIZADO NLT-PC 3 X 14',
    cantidad: 100, cantidad_recibida: 100, costo_unit: 4.7116,
    presentacion: 'ROLLO x100 MT', presentacion_factor: 100, batch_id: 990098,
  }],
  archivos: null,
};
// Pedido PENDIENTE ya ingresado con 4 decimales: al abrirlo para editar debe mostrar 4.7116, no 4.71.
const compraPendienteDecimal = {
  id: 800040, provider_id: null, proveedor: 'FERRETERA DECIMAL IA', estado: 'PENDIENTE', notas: '',
  autor: 'PRUEBA IA', created_at: '2026-11-29T12:00:00.000Z',
  compras_detalle: [{ id: 990101, product_id: '990150', product_name: 'MANGUERA PRUEBA IA', cantidad: 100, costo_unit: 4.7116, presentacion: 'ROLLO x100 MT', presentacion_factor: 100, batch_id: null }],
  archivos: null,
};
// Pedido ya armado en rollos: 1 ROLLO x100 MT a S/ 50 por rollo (S/ 0.50 por metro en la base).
const compraRollo = {
  id: 800039, provider_id: null, proveedor: 'FERRETERA ROLLO IA', estado: 'PENDIENTE', notas: '',
  autor: 'PRUEBA IA', created_at: '2026-11-29T10:00:00.000Z',
  compras_detalle: [{
    id: 990100, product_id: '990150', product_name: 'MANGUERA PRUEBA IA', cantidad: 100,
    costo_unit: 0.5, presentacion: 'ROLLO x100 MT', presentacion_factor: 100, batch_id: null,
  }],
  archivos: null,
};

const nav = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true, args: ['--no-sandbox', '--window-size=1437,900'], defaultViewport: { width: 1437, height: 900 },
});
const page = await nav.newPage();
const errores = [];
const escrituras = [];
const rpc = [];
const resultados = [];
const ok = (nombre, condicion, extra = '') => {
  resultados.push(!!condicion);
  console.log(`${condicion ? 'OK   ' : 'FALLO'} ${nombre}${extra ? ' | ' + extra : ''}`);
};
const tecla = async (k) => { await page.keyboard.press(k); await pausa(160); };
const foco = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || '');
const escribir = async (selector, valor) => {
  await page.focus(selector);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type(String(valor));
  await pausa(120);
};
const abrir = async (id) => { await page.focus(id); await tecla('Enter'); };
const ultimo = (ruta, metodo) => [...escrituras].reverse().find((e) => e.ruta === ruta && e.metodo === metodo)?.cuerpo;
const textoDialogo = () => page.evaluate(() => document.getElementById('dialogo-sistema-texto')?.textContent || '');

try {
  page.on('pageerror', (e) => errores.push(e.message));
  // El aviso de clave duplicada sale solo porque el dato falso se devuelve dos veces (creado + listado).
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (m.text().includes('two children with the same key')) return;
    errores.push('consola: ' + m.text());
  });
  await page.setCacheEnabled(false);
  await page.evaluateOnNewDocument(() => localStorage.setItem('nego_tipos_negocio', JSON.stringify(['servicios', 'comercio'])));
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    try {
      const url = new URL(req.url());
      const ruta = url.pathname;
      const metodo = req.method();
      if (metodo === 'OPTIONS') return req.continue();

      if (ruta.includes('/rpc/')) {
        const nombre = ruta.split('/').pop();
        if (nombre === 'fn_login') return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'TOKEN-IA', ...EMPLEADO }) });
        if (nombre === 'fn_validar_sesion') return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify(EMPLEADO) });
        if (nombre === 'fn_cerrar_sesion') return responder(req, { status: 200, contentType: 'application/json', body: '{"success":true}' });
        if (metodo === 'POST') rpc.push({ nombre, cuerpo: JSON.parse(req.postData() || '{}') });
        if (nombre === 'fn_recibir_compra') {
          // Simula lo que el servidor escribe: la lista pasa a RECIBIDO con lo que llegó y su costo.
          const cuerpo = JSON.parse(req.postData() || '{}');
          const items = Array.isArray(cuerpo.p_items) ? cuerpo.p_items : [];
          compraPendiente.estado = 'RECIBIDO';
          compraPendiente.recibido_at = new Date().toISOString();
          compraPendiente.recibido_por = 'PRUEBA IA';
          compraPendiente.documento = cuerpo.p_documento || null;
          compraPendiente.compras_detalle = compraPendiente.compras_detalle.map((d) => {
            const item = items.find((x) => String(x.detalle_id) === String(d.id));
            return item ? { ...d, cantidad_recibida: item.cantidad, costo_unit: item.costo ?? d.costo_unit } : d;
          });
          return responder(req, { status: 200, contentType: 'application/json', body: '{"success":true,"lotes":1,"cambios":[]}' });
        }
        return responder(req, { status: 200, contentType: 'application/json', body: '[]' });
      }

      if (ruta === '/rest/v1/empresa_config') {
        const config = { id: 1, nombre_empresa: 'PRUEBA IA', logo_url: '', tipos_negocio: ['servicios', 'comercio'] };
        return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify(objetoOLista(req, config)) });
      }
      if (ruta === '/rest/v1/products' || ruta === '/rest/v1/productos') {
        if (metodo === 'POST' || metodo === 'PATCH') {
          const cuerpo = JSON.parse(req.postData() || '[]');
          const fila = Array.isArray(cuerpo) ? cuerpo[0] || {} : cuerpo;
          escrituras.push({ ruta, metodo, cuerpo: fila });
          return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify(objetoOLista(req, { ...producto, ...fila })) });
        }
        return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify([producto]) });
      }
      if (ruta === '/rest/v1/compras') {
        if (metodo === 'POST') {
          const cuerpo = JSON.parse(req.postData() || '[]');
          const fila = Array.isArray(cuerpo) ? cuerpo[0] || {} : cuerpo;
          escrituras.push({ ruta, metodo, cuerpo: fila });
          return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify(objetoOLista(req, { ...compraPendiente, ...fila })) });
        }
        return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify([compraPendiente, compraRollo, compraRecibida, compraPendienteDecimal]) });
      }
      if (ruta === '/rest/v1/compras_detalle' && metodo === 'POST') {
        const cuerpo = JSON.parse(req.postData() || '[]');
        escrituras.push({ ruta, metodo, cuerpo });
        // El servidor pondría un id; el dato falso también lo necesita para las claves de React.
        compraPendiente.compras_detalle = (Array.isArray(cuerpo) ? cuerpo : [cuerpo]).map((d, i) => ({ ...d, id: 990099 + i }));
        return responder(req, { status: 200, contentType: 'application/json', body: '[]' });
      }
      if (ruta === '/rest/v1/batches' && metodo === 'POST') {
        const cuerpo = JSON.parse(req.postData() || '[]');
        const fila = Array.isArray(cuerpo) ? cuerpo[0] || {} : cuerpo;
        escrituras.push({ ruta, metodo, cuerpo: fila });
        return responder(req, { status: 200, contentType: 'application/json', body: JSON.stringify(objetoOLista(req, fila)) });
      }
      if (ruta.startsWith('/rest/v1/')) {
        if (metodo !== 'GET' && metodo !== 'HEAD') escrituras.push({ ruta, metodo, cuerpo: req.postData() || '' });
        return responder(req, { status: 200, contentType: 'application/json', body: '[]' });
      }
      return req.continue();
    } catch (e) {
      errores.push('interceptor: ' + e.message);
      try { await req.continue(); } catch {}
    }
  });

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.focus('#input-login-usuario');
  await page.keyboard.type('admin@siumax.com');
  await tecla('Enter');
  await page.focus('#input-login-password');
  await page.keyboard.type(process.env.SIUMAX_ADMIN_CLAVE || '');
  await tecla('Enter');
  await page.waitForSelector('#sidebar-btn-inventario', { timeout: 20000 });
  await pausa(600);
  await abrir('#sidebar-btn-inventario');
  await page.waitForSelector('#btn-nuevo-producto', { timeout: 15000 });

  // ---------- 1) Producto: los cuatro precios se convierten a soles ----------
  await abrir('#btn-nuevo-producto');
  await page.waitForSelector('#btn-naturaleza-unidad', { timeout: 10000 });
  await abrir('#btn-naturaleza-unidad');
  await page.waitForSelector('#input-nombre-producto', { timeout: 10000 });
  await escribir('#input-nombre-producto', 'PRODUCTO MONEDA IA');
  await escribir('#input-precio-producto', '20');

  // 29/11/2026: Tab llega al selector, pero las flechas ya no lo atrapan: van al campo vecino.
  // Para cambiar de moneda con teclado: Enter abre la lista, flechas eligen y Enter confirma.
  await tecla('Tab');
  ok('Tab desde el precio va al selector de moneda', (await foco()) === 'moneda-pvp', await foco());
  await tecla('ArrowDown');
  const focoTrasFlecha = await foco();
  ok('ArrowDown no deja atrapado el foco en el selector', focoTrasFlecha !== 'moneda-pvp' && !!focoTrasFlecha, focoTrasFlecha);
  await page.focus('#moneda-pvp');
  await tecla('ArrowUp');
  ok('ArrowUp vuelve al precio, no se queda en la moneda', (await foco()) === 'input-precio-producto', await foco());
  await page.focus('#moneda-pvp');
  await tecla('ArrowLeft');
  ok('ArrowLeft también sale del selector', (await foco()) === 'input-precio-producto', await foco());
  await page.focus('#moneda-pvp');
  await tecla('Enter');
  await tecla('ArrowDown');
  await tecla('Enter');
  const monedaTrasEnter = await page.$eval('#moneda-pvp', (e) => e.value);
  ok('Enter + flecha + Enter cambia Soles a Dólares', monedaTrasEnter === 'USD', monedaTrasEnter);
  await escribir('#moneda-pvp-cambio', '3.75');

  await escribir('#input-precio-mayorista-producto', '10');
  await page.select('#moneda-mayorista', 'EUR'); await pausa(120);
  await escribir('#moneda-mayorista-cambio', '4');
  await abrir('#btn-toggle-opciones-avanzadas');
  await page.waitForSelector('#escala-desde-0', { timeout: 10000 });

  await escribir('#escala-desde-0', '2');
  await escribir('#escala-precio-0', '5');
  await page.select('#moneda-escala-0', 'USD'); await pausa(120);
  await escribir('#moneda-escala-0-cambio', '3.75');

  await escribir('#pres-factor-0', '12');
  await escribir('#pres-precio-0', '60');
  await page.select('#moneda-pres-0', 'USD'); await pausa(120);
  await escribir('#moneda-pres-0-cambio', '3.75');

  await abrir('#btn-guardar-producto');
  await page.waitForSelector('#dialogo-sistema-aceptar', { timeout: 15000 });
  await tecla('Enter');
  const prod = ultimo('/rest/v1/products', 'POST');
  ok('PVP: US$ 20 × 3.75 se guarda como S/ 75', prod?.price === 75, JSON.stringify(prod?.price));
  ok('Mayorista: € 10 × 4 se guarda como S/ 40', prod?.precio_mayorista === 40, JSON.stringify(prod?.precio_mayorista));
  ok('Escala: US$ 5 × 3.75 se guarda como S/ 18.75', prod?.precios_cantidad?.[0]?.precio === 18.75, JSON.stringify(prod?.precios_cantidad));
  ok('Presentación: US$ 60 × 3.75 se guarda como S/ 225', prod?.presentaciones?.[0]?.precio === 225, JSON.stringify(prod?.presentaciones));

  // ---------- 2) Compras: costo unitario al armar la lista ----------
  await abrir('#btn-tab-compras');
  await page.waitForSelector('#btn-nueva-compra', { timeout: 10000 });
  await abrir('#btn-nueva-compra');
  await page.waitForSelector('#compra-buscar', { timeout: 10000 });
  await escribir('#compra-buscar', 'MANGUERA PRUEBA IA');
  await pausa(350);
  await tecla('Enter');
  await page.waitForSelector('[data-producto] input[data-nav="2,1"]', { timeout: 10000 });
  // Teclado puro: Tab desde el buscador hasta el costo de la única fila (data-nav 2,1)
  await pausa(200);
  let encontrado = false;
  for (let n = 0; n < 30; n += 1) {
    if (await page.evaluate(() => document.activeElement?.getAttribute('data-nav') === '2,1')) { encontrado = true; break; }
    await tecla('Tab');
  }
  ok('Tab llega al costo unitario de la fila', encontrado, await foco());
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('20');
  await pausa(200);
  const pieAntes = await page.evaluate(() => {
    const ids = ['btn-importar-compra', 'btn-guardar-compra'];
    const els = ids.map((id) => document.getElementById(id));
    if (els.some((e) => !e)) return { bien: false };
    return { bien: Math.abs(els[0].getBoundingClientRect().top - els[1].getBoundingClientRect().top) <= 4 };
  });
  ok('Los botones del pie siguen en una fila', pieAntes.bien, JSON.stringify(pieAntes));
  await page.select('#moneda-costo-0', 'USD'); await pausa(120);
  await escribir('#moneda-costo-0-cambio', '3.75');
  await abrir('#btn-guardar-compra');
  await pausa(500);
  const det = ultimo('/rest/v1/compras_detalle', 'POST');
  ok('Compras: US$ 20 × 3.75 se guarda como costo_unit 75', (Array.isArray(det) ? det[0] : det)?.costo_unit === 75, JSON.stringify(det));

  // ---------- 2b) Costo con decimales: el detalle debe mostrarlo completo para que cuadre el subtotal ----------
  // Al guardar, la lista queda en "Pendientes"; volvemos a "Todas" para ver la compra ya recibida.
  await page.select('#filtro-compras', 'TODAS'); await pausa(200);
  await page.waitForSelector('[data-compra="800037"]', { timeout: 10000 });
  await abrir('[data-compra="800037"]');
  await page.waitForSelector('[role="dialog"] table tbody tr', { timeout: 10000 });
  const filaCosto = await page.evaluate(() => {
    const tr = [...document.querySelectorAll('[role="dialog"] table tbody tr')]
      .find((x) => (x.textContent || '').includes('CABLE VULCANIZADO NLT-PC 3 X 14'));
    return [...(tr?.querySelectorAll('td') || [])].map((td) => (td.textContent || '').trim());
  });
  ok('Detalle muestra el PRECIO DEL ROLLO con 2 decimales (S/ 471.16)',
    filaCosto.some((t) => t === 'S/ 471.16'), JSON.stringify(filaCosto));
  ok('Detalle ya no muestra 4.7116 como si fuera el precio del rollo',
    !filaCosto.some((t) => t.includes('4.7116')), JSON.stringify(filaCosto));
  ok('Detalle: 1 rollo × S/ 471.16 = S/ 471.16 (cuadra con el subtotal)',
    filaCosto.filter((t) => t === 'S/ 471.16').length >= 2, JSON.stringify(filaCosto));
  await tecla('Escape');
  await pausa(200);

  // ---------- 2c) Editar una compra ya ingresada: el campo de costo NO debe redondear a 2 decimales ----------
  await page.waitForSelector('[data-compra="800040"]', { timeout: 10000 });
  await abrir('[data-compra="800040"]');
  await page.waitForSelector('#btn-detalle-editar', { timeout: 10000 });
  await abrir('#btn-detalle-editar');
  await page.waitForSelector('input[aria-label^="Costo de "]', { timeout: 10000 });
  const campoCosto = await page.$eval('input[aria-label^="Costo de "]', (e) => ({ valor: e.value, paso: e.getAttribute('step') }));
  ok('Editar compra ya ingresada muestra el precio del rollo (471.16, no 4.7116)',
    campoCosto.valor === '471.16', JSON.stringify(campoCosto));
  ok('El campo de dinero usa 2 decimales (step 0.01)', campoCosto.paso === '0.01', JSON.stringify(campoCosto));
  await tecla('Escape');
  await pausa(200);
  await tecla('Escape');
  await pausa(200);

  // ---------- 2d) Caso del dueño: al guardar una compra nueva el filtro queda en PENDIENTES ----------
  await page.select('#filtro-compras', 'PENDIENTE');
  await pausa(200);

  // ---------- 3) Compras: costo al recibir (va a fn_recibir_compra) ----------
  await page.waitForSelector('[data-compra="800038"]', { timeout: 10000 });
  await abrir('[data-compra="800038"]');
  await page.waitForSelector('#btn-detalle-recibir', { timeout: 10000 });
  await abrir('#btn-detalle-recibir');
  await page.waitForSelector('input[data-nav="2,2"]', { timeout: 10000 });
  await escribir('input[data-nav="2,2"]', '20');
  await page.select('#moneda-costo-0', 'USD'); await pausa(120);
  await escribir('#moneda-costo-0-cambio', '3.75');
  await abrir('#btn-confirmar-recepcion');
  await page.waitForSelector('#dialogo-sistema-aceptar', { timeout: 10000 });
  await tecla('Enter');
  await pausa(500);
  const recibir = [...rpc].reverse().find((r) => r.nombre === 'fn_recibir_compra');
  ok('Recepción: US$ 20 × 3.75 se envía como costo 75', recibir?.cuerpo?.p_items?.[0]?.costo === 75, JSON.stringify(recibir?.cuerpo?.p_items));
  await page.waitForSelector('#dialogo-sistema-aceptar', { timeout: 10000 });
  await tecla('Enter');
  await pausa(600);

  // La lista y el detalle deben traer el costo y el total nuevos SIN recargar la página.
  const filaRecienRecibida = await page.evaluate(() => document.querySelector('[data-compra="800038"]')?.textContent || '');
  ok('Al recibir con el filtro PENDIENTES (como al guardar una compra nueva), la compra NO desaparece',
    !!filaRecienRecibida, JSON.stringify(filaRecienRecibida.slice(0, 120)));
  ok('Al recibir, la fila ya dice RECIBIDO sin recargar', /RECIBIDO/i.test(filaRecienRecibida), filaRecienRecibida.slice(0, 200));
  await abrir('[data-compra="800038"]');
  await page.waitForSelector('[role="dialog"] table tbody tr', { timeout: 10000 });
  const celdasRecibidas = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] table tbody tr')]
    .flatMap((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent || '').trim())));
  ok('Al recibir, el detalle ya muestra el costo y el total nuevos sin recargar',
    celdasRecibidas.includes('S/ 75.00'), JSON.stringify(celdasRecibidas));
  await tecla('Escape');
  await pausa(200);

  // ---------- 4) Recibir en rollos: dice el rollo y su precio, y guarda metros/soles por metro ----------
  await page.waitForSelector('[data-compra="800039"]', { timeout: 10000 });
  await abrir('[data-compra="800039"]');
  await page.waitForSelector('#btn-detalle-recibir', { timeout: 10000 });
  await abrir('#btn-detalle-recibir');
  await page.waitForSelector('input[data-nav="2,1"]', { timeout: 10000 });
  const vistaRollo = await page.evaluate(() => ({
    pedido: document.querySelector('[data-presentacion-recibir]')?.textContent || '',
    precio: document.querySelector('input[data-nav="2,2"]')?.value || '',
    etiqueta: document.body.innerText.includes('Costo por ROLLO x100 MT'),
    llegado: document.querySelector('input[data-nav="2,1"]')?.value || '',
  }));
  ok('Recibir muestra el pedido como 1 ROLLO x100 MT (100 M)', vistaRollo.pedido.includes('1 ROLLO x100 MT (100 M)'), vistaRollo.pedido);
  ok('Recibir muestra 1 rollo que llegó', vistaRollo.llegado === '1', vistaRollo.llegado);
  ok('Recibir muestra el costo por rollo, no por metro', vistaRollo.precio === '50' && vistaRollo.etiqueta, JSON.stringify(vistaRollo));
  await escribir('input[data-nav="2,1"]', '2');
  await escribir('input[data-nav="2,2"]', '20');
  await page.select('#moneda-costo-0', 'USD'); await pausa(120);
  await escribir('#moneda-costo-0-cambio', '3.75');
  const equivalente = await page.$eval('[data-llegado-unidades]', (e) => e.textContent || '');
  ok('Recibir dice cuántos metros son los rollos que llegaron', equivalente.includes('200 M'), equivalente);
  await abrir('#btn-confirmar-recepcion');
  await page.waitForSelector('#dialogo-sistema-aceptar', { timeout: 10000 });
  await tecla('Enter');
  await pausa(500);
  const recibirRollo = [...rpc].reverse().find((r) => r.nombre === 'fn_recibir_compra');
  ok('Recibir envía 200 m y S/ 0.75 por metro',
    recibirRollo?.cuerpo?.p_items?.[0]?.cantidad === 200 && recibirRollo?.cuerpo?.p_items?.[0]?.costo === 0.75,
    JSON.stringify(recibirRollo?.cuerpo?.p_items));
  await page.waitForSelector('#dialogo-sistema-aceptar', { timeout: 10000 });
  await tecla('Enter');
  await pausa(300);

  // ---------- 5) Lote: costo de compra total ----------
  await abrir('#btn-ingresar-lote');
  await page.waitForSelector('#input-buscar-producto-lote', { timeout: 10000 });
  await escribir('#input-buscar-producto-lote', 'MANGUERA PRUEBA IA');
  await tecla('Enter');
  await page.waitForSelector('#input-cantidad-lote', { timeout: 10000 });
  await escribir('#input-cantidad-lote', '10');
  await escribir('#input-costo-total-lote', '2000');
  await page.select('#moneda-costo-lote', 'JPY'); await pausa(120);
  await escribir('#moneda-costo-lote-cambio', '0.027');
  const aviso = await page.evaluate(() => document.body.innerText.includes('Se registra como S/ 54.00'));
  ok('El lote avisa que ¥ 2000 se registra como S/ 54.00', aviso);
  await abrir('#btn-guardar-lote');
  await pausa(700);
  const lote = ultimo('/rest/v1/batches', 'POST');
  ok('Lote: ¥ 2000 × 0.027 → cost_total 54 y cost_unit 5.4', lote?.cost_total === 54 && lote?.cost_unit === 5.4, JSON.stringify({ total: lote?.cost_total, unit: lote?.cost_unit }));

  ok('Sin errores de JavaScript', errores.length === 0, errores.slice(0, 3).join(' | '));
  const esperadas = ['/rest/v1/products', '/rest/v1/compras', '/rest/v1/compras_detalle', '/rest/v1/batches', '/rest/v1/inventory_movements'];
  const fallas = escrituras.filter((e) => !esperadas.includes(e.ruta));
  ok('Sin escrituras inesperadas', fallas.length === 0, fallas.map((f) => f.ruta).join(', '));
} catch (e) {
  ok('La prueba terminó sin error de ejecución', false, e?.message || String(e));
} finally {
  const buenos = resultados.filter(Boolean).length;
  console.log(`\n${buenos}/${resultados.length} verificaciones OK · errores JS: ${errores.length} · escrituras capturadas: ${escrituras.length}`);
  await nav.close();
  process.exit(buenos === resultados.length ? 0 : 1);
}
