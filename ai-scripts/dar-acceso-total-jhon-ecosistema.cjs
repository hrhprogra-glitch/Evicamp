// Dar a jhon (ecosistema) rol Administrador y acceso total, desde Ajustes › Usuarios, TODO POR TECLADO.
// Paso previo: respaldo de la tabla empleados en el VPS. Cambio REAL en ecosistema (pedido del dueño).
// Las credenciales se leen de .env.vps y NUNCA se imprimen.
const path = require('path');
const fs = require('fs');
process.loadEnvFile(path.join(__dirname, '..', '.env.vps'));

const { createRequire } = require('node:module');
const requireTest = createRequire(path.join(__dirname, '..', 'herramientas-pruebas', 'x.js'));
const { NodeSSH } = require('node-ssh');
const { conexionVps } = require('./vps.cjs');
const puppeteer = requireTest('puppeteer-core');

const SITIO = 'https://ecosistema123.duckdns.org';
const JHON_EMAIL = 'jhon@ecosistema.com';
const JHON_ID = '20f3498f-8254-4dc4-8003-4a6d1601aa72';
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);

(async () => {
  // ---------- 1) Respaldo (solo lectura, no toca la app) ----------
  const ssh = new NodeSSH();
  await ssh.connect(conexionVps);
  const destino = `/var/lib/postgresql/respaldo-ecosistema-empleados-antes-admin-jhon-${sello}.dump`;
  const cmd = `sudo -u postgres pg_dump -Fc -t empleados -f ${destino} ecosistema && sudo -u postgres test -s ${destino} && echo RESPALDO_OK ${destino}`;
  const resp = await ssh.execCommand(cmd);
  ssh.dispose();
  if (resp.code !== 0 || !/RESPALDO_OK/.test(resp.stdout)) throw new Error('No se pudo hacer el respaldo: ' + (resp.stderr || resp.stdout));
  console.log('Respaldo:', resp.stdout.trim());

  // ---------- 2) Abrir la app y entrar por teclado ----------
  const nav = await puppeteer.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'], defaultViewport: { width: 1437, height: 900 },
  });
  const page = await nav.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  try {
    await page.goto(SITIO, { waitUntil: 'networkidle2', timeout: 90000 });
    await page.waitForSelector('#input-login-usuario', { timeout: 30000 });
    await page.focus('#input-login-usuario');
    await page.keyboard.type(process.env.ECOSISTEMA_ADMIN_USUARIO || '');
    await page.focus('#input-login-password');
    await page.keyboard.type(process.env.ECOSISTEMA_ADMIN_CLAVE || '');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#sidebar-btn-configuracion', { timeout: 40000 });
    await pausa(2000);

    // Guardar estado anterior del usuario (para poder revertir si hiciera falta)
    const token = await page.evaluate(() => localStorage.getItem('gestorpro_sesion'));
    if (!token) throw new Error('No se obtuvo la sesión del navegador');
    const antes = await fetch(`${SITIO}/rest/v1/empleados_publico?id=eq.${JHON_ID}&select=id,nombre,email,rol,estado,permisos`, {
      headers: { apikey: 'public-anon-key', 'x-sesion': token },
    }).then((r) => r.json());
    if (!antes[0] || antes[0].email !== JHON_EMAIL) throw new Error('No se encontró a jhon en la lista de usuarios');
    const copia = path.join('C:/Users/ADMIN/AppData/Local/Temp/opencode', `jhon-antes-${sello}.json`);
    fs.writeFileSync(copia, JSON.stringify(antes[0], null, 2));
    console.log('Estado anterior guardado en:', copia);
    console.log('Antes:', JSON.stringify({ rol: antes[0].rol, estado: antes[0].estado, permisos: antes[0].permisos }));

    // ---------- 3) Ajustes › Usuarios › fila de jhon, con teclado ----------
    await page.focus('#sidebar-btn-configuracion');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#btn-tab-usuarios', { timeout: 20000 });
    await pausa(700);
    await page.focus('#btn-tab-usuarios');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#tabla-usuarios-ajustes', { timeout: 20000 });
    await pausa(1200);

    const fila = `#tabla-usuarios-ajustes tr[data-user-id="${JHON_ID}"]`;
    await page.waitForSelector(fila, { timeout: 20000 });
    await page.focus(fila);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#modal-usuario-container', { timeout: 15000 });
    await pausa(500);
    const titulo = await page.$eval('#modal-usuario-title', (e) => (e.textContent || '').trim());
    if (!/jhon/i.test(titulo)) throw new Error('Se abrió otro usuario: ' + titulo);
    console.log('Modal abierto:', titulo);

    // ---------- 4) Rol Administrador con flechas; eso marca "acceso total" ----------
    await page.focus('#select-rol-usuario-modal');
    await page.keyboard.press('Home');
    for (let i = 0; i < 8; i++) {
      const valor = await page.$eval('#select-rol-usuario-modal', (e) => e.value);
      if (valor === 'Administrador') break;
      await page.keyboard.press('ArrowUp');
    }
    const rol = await page.$eval('#select-rol-usuario-modal', (e) => e.value);
    if (rol !== 'Administrador') throw new Error('No se pudo dejar el rol en Administrador (queda ' + rol + ')');
    await pausa(400);
    const accesoTotal = await page.$eval('#btn-toggle-todos-permisos', (e) => (e.textContent || '').trim());
    console.log('Rol:', rol, '| botón:', accesoTotal);
    if (accesoTotal !== 'DESMARCAR TODO') throw new Error('El rol Administrador no marcó el acceso total');

    // ---------- 5) Guardar con Enter ----------
    await page.focus('#btn-guardar-modal-usuario');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.getElementById('modal-usuario-container'), { timeout: 30000 });
    await pausa(1500);

    // ---------- 6) Verificar en la base (solo lectura) ----------
    const despues = await fetch(`${SITIO}/rest/v1/empleados_publico?id=eq.${JHON_ID}&select=id,nombre,email,rol,estado,permisos`, {
      headers: { apikey: 'public-anon-key', 'x-sesion': token },
    }).then((r) => r.json());
    const j = despues[0] || {};
    const p = j.permisos || {};
    const claves = Object.keys(p);
    const todasTrue = claves.length > 0 && claves.every((k) => p[k] === true);
    const filaRol = await page.$eval(fila, (e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
    console.log('Después:', JSON.stringify({ rol: j.rol, estado: j.estado, totalPermisos: claves.length, todasTrue }));
    console.log('Fila en pantalla:', filaRol.slice(0, 120));
    console.log('Errores JS:', errores.length);
    if (j.rol !== 'Administrador' || j.estado !== 'ACTIVO' || !p.sistema_acceso_total || !todasTrue || errores.length) {
      throw new Error('La verificación final falló');
    }
    console.log('LISTO: jhon es Administrador con acceso total.');
  } finally {
    await nav.close();
  }
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
