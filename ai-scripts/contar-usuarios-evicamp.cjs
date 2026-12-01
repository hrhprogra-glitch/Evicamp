// Cuenta los usuarios (empleados) de Evicamp. SOLO LECTURA: no escribe nada.
const { NodeSSH } = require('node-ssh');
const { conexionVps } = require('./vps.cjs');

async function psql(ssh, sql) {
  const b64 = Buffer.from(sql, 'utf8').toString('base64');
  const res = await ssh.execCommand(`echo ${b64} | base64 -d | sudo -u postgres psql -tA -v ON_ERROR_STOP=1 -d postgres`);
  if (res.code !== 0) throw new Error(`Fallo SQL: ${res.stderr || res.stdout}`);
  return res.stdout;
}

(async () => {
  const ssh = new NodeSSH();
  await ssh.connect(conexionVps);
  const sql = "SET statement_timeout='15s'; SET lock_timeout='5s'; SELECT count(*) FROM empleados; SELECT nombre || ' | ' || email || ' | ' || rol FROM empleados ORDER BY nombre;";
  console.log(await psql(ssh, sql));
  ssh.dispose();
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
