// Solo lectura: comprueba que el icono de la pestaña cambia SOLO en ecosistema.
// Ejecuta el script que hay dentro de index.html con un "navegador falso".
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const codigo = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('SIUMAX_TEMA_PREDETERMINADO'));
if (!codigo) throw new Error('No se encontró el script de tema/nombre del sitio en index.html');

function simular(hostname) {
  const enlaces = {
    'link[rel="manifest"]': { href: '/manifest.json', setAttribute(k, v) { this.href = v; }, getAttribute() { return this.href; } },
    'link[rel="icon"]': { href: '/icons/favicon-32.png', setAttribute(k, v) { this.href = v; }, getAttribute() { return this.href; } },
    'link[rel="apple-touch-icon"]': { href: '/icons/apple-touch-icon.png', setAttribute(k, v) { this.href = v; }, getAttribute() { return this.href; } },
    'meta[name="apple-mobile-web-app-title"]': { content: 'SiuMax Nego', setAttribute(k, v) { this.content = v; } },
  };
  const clases = new Set();
  const attrs = {};
  const doc = {
    title: 'SiuMax Nego',
    documentElement: {
      classList: { add: (c) => clases.add(c) },
      setAttribute: (k, v) => { attrs[k] = v; },
    },
    querySelector: (s) => enlaces[s] || null,
  };
  const ctx = {
    location: { hostname },
    localStorage: { getItem: () => null },
    document: doc,
    console,
  };
  ctx.window = ctx; // el script guarda variables en window
  vm.runInNewContext(codigo, ctx);
  return {
    title: doc.title,
    favicon: enlaces['link[rel="icon"]'].getAttribute('href'),
    apple: enlaces['link[rel="apple-touch-icon"]'].getAttribute('href'),
    manifest: enlaces['link[rel="manifest"]'].getAttribute('href'),
    clases: [...clases],
    attrs,
  };
}

const pruebas = [];
const ok = (nombre, condicion, extra = '') => {
  pruebas.push(!!condicion);
  console.log(`${condicion ? 'OK   ' : 'FALLO'} ${nombre}${extra ? ' | ' + extra : ''}`);
};

const eco = simular('ecosistema123.duckdns.org');
ok('Ecosistema: título ECO SISTEMAS URH', eco.title === 'ECO SISTEMAS URH', eco.title);
ok('Ecosistema: icono de la pestaña es el de ECO', eco.favicon === '/icons/icono-ecosistema-256.png', eco.favicon);
ok('Ecosistema: icono Apple es el de ECO', eco.apple === '/icons/icono-ecosistema-192.png', eco.apple);
ok('Ecosistema: manifiesto es el de ECO', eco.manifest === '/manifest-ecosistema.json', eco.manifest);
ok('Ecosistema: clase de sitio oficial', eco.clases.includes('sitio-ecosistema'));

const otro = simular('evicamp.duckdns.org');
ok('Otros sitios: icono de SiuMax intacto', otro.favicon === '/icons/favicon-32.png', otro.favicon);
ok('Otros sitios: título SiuMax Nego', otro.title === 'SiuMax Nego', otro.title);
ok('Otros sitios: manifiesto normal', otro.manifest === '/manifest.json', otro.manifest);

const manifests = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'manifest-ecosistema.json'), 'utf8'));
ok('Manifiesto ECO usa los iconos de ECO', manifests.icons.every((i) => i.src.startsWith('/icons/icono-ecosistema-')), JSON.stringify(manifests.icons.map((i) => i.src)));
for (const f of ['icono-ecosistema-192.png', 'icono-ecosistema-256.png']) {
  ok(`Existe ${f}`, fs.existsSync(path.join(__dirname, '..', '..', 'public', 'icons', f)));
}

const buenos = pruebas.filter(Boolean).length;
console.log(`\n${buenos}/${pruebas.length} verificaciones OK`);
process.exit(buenos === pruebas.length ? 0 : 1);
