// Prueba SIN impresora: ejecuta el handler real de escritorio/main.js con Electron falso
// y comprueba que los tickets cortos quedan igual y los largos usan rollo 80mm auto (hasta 3276 mm).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const archivo = path.join(__dirname, '..', '..', 'escritorio', 'main.js');
const codigo = fs.readFileSync(archivo, 'utf8');

const handlers = new Map();
let alturaSimulada = 0;
let estilos = [];
let opcionesImpresion = null;
let contenidoSize = null;

const webContents = {
  setZoomFactor() {},
  loadURL: async () => {},
  setContentSize: (...args) => { contenidoSize = args; },
  executeJavaScript: async (script) => {
    const m = script.match(/st\.textContent = ("(?:[^"\\]|\\.)*");/);
    if (m) estilos.push(JSON.parse(m[1]));
    if (script.includes('return Math.ceil(Math.max(')) return alturaSimulada;
    return undefined;
  },
  print: (opciones, cb) => { opcionesImpresion = opciones; cb(true, null); },
  getPrintersAsync: async () => [],
  on() {},
};
class BrowserWindow {
  constructor() { this.webContents = webContents; }
  static getAllWindows() { return []; }
  isDestroyed() { return false; }
  destroy() {}
  setIcon() {}
  setTitle() {}
  isFullScreen() { return false; }
  setFullScreen() {}
  toggleDevTools() {}
  async loadURL() {}
  setContentSize(...args) { contenidoSize = args; }
}

const ipcMain = { handle: (canal, fn) => handlers.set(canal, fn) };
const app = {
  getPath: () => path.join(__dirname, '..', '..', 'escritorio', 'salida'),
  getVersion: () => '1.2.26',
  isPackaged: false,
  requestSingleInstanceLock: () => true,
  whenReady: () => ({ then() {} }),
  on() {},
  quit() {},
  getLocale: () => 'es',
};
const fakeElectron = {
  app,
  BrowserWindow,
  ipcMain,
  Menu: { setApplicationMenu() {}, buildFromTemplate: (x) => x },
  shell: { openExternal: async () => {} },
  dialog: { showMessageBox: async () => ({}), showMessageBoxSync: () => 0 },
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
  net: { fetch: async () => ({ ok: false }) },
};
const fakeUpdater = {
  autoUpdater: { on() {}, checkForUpdates: async () => {}, autoDownload: false, autoInstallOnAppQuit: false },
};

function requireFake(nombre) {
  if (nombre === 'electron') return fakeElectron;
  if (nombre === 'electron-updater') return fakeUpdater;
  return require(nombre);
}

vm.runInNewContext(codigo, {
  require: requireFake,
  module: { exports: {} },
  exports: {},
  console,
  process,
  Buffer,
  URL,
  setTimeout,
  setInterval,
  clearInterval,
  __dirname: path.join(__dirname, '..', '..', 'escritorio'),
}, { filename: archivo });

const imprimir = handlers.get('imprimir');
if (typeof imprimir !== 'function') throw new Error('No se registró el handler de impresión');

async function probar(nombre, alto, esperado) {
  alturaSimulada = alto;
  estilos = [];
  opcionesImpresion = null;
  const r = await imprimir({}, { html: '<!doctype html><html><body>ticket</body></html>', titulo: nombre });
  const estilo = estilos[estilos.length - 1] || '';
  const chequeos = [
    ['impresión correcta', r.ok === true],
    ['márgenes sin blanco', opcionesImpresion?.margins?.marginType === 'none'],
    ['solo la página 1', JSON.stringify(opcionesImpresion?.pageRanges) === '[{"from":0,"to":0}]'],
    ['escala 100', opcionesImpresion?.scaleFactor === 100],
    ['padding izquierdo 4mm', estilo.includes('padding:0 0 0 4mm')],
    ['tamaño de página', esperado.largo ? estilo.includes('@page{size:80mm auto;margin:0!important}') : estilo.includes('@page{margin:0!important;size:auto}')],
    ['preferCSSPageSize', esperado.largo ? opcionesImpresion?.preferCSSPageSize === true : opcionesImpresion?.preferCSSPageSize === undefined],
    ['cubierta de 3276 mm', !esperado.largo || (estilo.includes('80mm auto') && opcionesImpresion?.header === '' && opcionesImpresion?.footer === '')],
    ['ventana acorde al alto', contenidoSize && contenidoSize[1] >= Math.max(alto + 20, 200)],
  ];
  for (const [etiqueta, ok] of chequeos) console.log(`${ok ? 'OK   ' : 'FALLO'} ${nombre}: ${etiqueta}`);
  return chequeos.every(([, ok]) => ok);
}

(async () => {
  let todoBien = true;
  todoBien = (await probar('corto (1 producto, ~290px)', 290, { largo: false })) && todoBien;
  todoBien = (await probar('largo (15 productos, ~1067px)', 1067, { largo: true })) && todoBien;
  console.log(`\n${todoBien ? 'TODO BIEN' : 'HAY FALLOS'}`);
  process.exit(todoBien ? 0 : 1);
})();
