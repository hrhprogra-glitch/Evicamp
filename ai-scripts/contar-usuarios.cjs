// Cuenta los usuarios (empleados) de cada sitio. SOLO LECTURA.
// Las credenciales salen de .env.vps y NUNCA se imprimen.
const path = require('path');
process.loadEnvFile(path.join(__dirname, '..', '.env.vps'));

const SITIOS = [
  { nombre: 'Nego (siumax pruebas)', url: 'https://nego.siumax.duckdns.org', user: process.env.SIUMAX_ADMIN_USUARIO || 'admin@siumax.com', pass: process.env.SIUMAX_ADMIN_CLAVE },
  { nombre: 'Evicamp', url: 'https://evicamp.duckdns.org', user: process.env.EVICAMP_ADMIN_USUARIO || 'evi', pass: process.env.EVICAMP_ADMIN_CLAVE || process.env.SIUMAX_ADMIN_CLAVE },
  { nombre: 'Ecosistema', url: 'https://ecosistema123.duckdns.org', user: process.env.ECOSISTEMA_ADMIN_USUARIO, pass: process.env.ECOSISTEMA_ADMIN_CLAVE },
];

(async () => {
  for (const s of SITIOS) {
    try {
      const login = await fetch(`${s.url}/rest/v1/rpc/fn_login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: 'public-anon-key' },
        body: JSON.stringify({ p_email: s.user, p_password: s.pass }),
      });
      const crudo = await login.json().catch(() => []);
      const sesion = Array.isArray(crudo) ? (crudo[0] || {}) : (crudo || {});
      if (!login.ok || !sesion.token) {
        console.log(`${s.nombre}: login falló (${login.status}) ${JSON.stringify(crudo).slice(0, 120)}`);
        continue;
      }
      const r = await fetch(`${s.url}/rest/v1/empleados_publico?select=id,nombre,email`, {
        headers: { apikey: 'public-anon-key', 'x-sesion': sesion.token, Range: '0-9999' },
      });
      if (!r.ok) {
        console.log(`${s.nombre}: consulta ${r.status} ${(await r.text()).slice(0, 120)}`);
        continue;
      }
      const filas = await r.json();
      console.log(`${s.nombre}: ${filas.length} usuario(s)`);
      for (const f of filas) console.log(`   - ${f.nombre} <${f.email}>`);
    } catch (e) {
      console.log(`${s.nombre}: error ${e.message}`);
    }
  }
})();
