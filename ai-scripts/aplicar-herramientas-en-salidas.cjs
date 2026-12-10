// Aplica servidor/sql/herramientas-en-salidas.sql en UNA base, sin reiniciar la API.
// Uso: node ai-scripts/aplicar-herramientas-en-salidas.cjs <siumax|ecosistema|postgres> <ensayo|real>
//  ensayo: todo dentro de BEGIN … ROLLBACK (no queda nada).
//  real:   respaldo de herramientas + herramientas_prestamos + función de permisos, y aplica con lock_timeout.
const path = require('path');
const { NodeSSH } = require('node-ssh');
const { conexionVps } = require('./vps.cjs');

const [base, modo] = process.argv.slice(2);
if (!['siumax', 'ecosistema', 'postgres'].includes(base) || !['ensayo', 'real'].includes(modo)) {
  console.error('Uso: node ai-scripts/aplicar-herramientas-en-salidas.cjs <siumax|ecosistema|postgres> <ensayo|real>');
  process.exit(1);
}
const local = path.join(__dirname, '..', 'servidor', 'sql', 'herramientas-en-salidas.sql');

(async () => {
  const ssh = new NodeSSH();
  await ssh.connect(conexionVps);
  try {
    const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const remoto = `/tmp/herramientas-en-salidas-${sello}.sql`;
    await ssh.putFile(local, remoto);
    await ssh.execCommand(`chmod 644 ${remoto}`);
    const psql = `runuser -u postgres -- psql -d ${base} -v ON_ERROR_STOP=1 -tA`;
    const antes = await ssh.execCommand(`${psql} -c "select count(*)||' herr | en uso '||coalesce(sum(cantidad_en_uso),0) from herramientas"`);
    console.log(`[${base}] antes:`, antes.stdout.trim());
    if (modo === 'real') {
      const dump = `${base}-antes-herramientas-en-salidas-${sello}.dump`;
      const r = await ssh.execCommand(`runuser -u postgres -- pg_dump -Fc -d ${base} -t public.herramientas -t public.herramientas_prestamos -f /tmp/${dump} && mv /tmp/${dump} /root/backups/ && runuser -u postgres -- psql -d ${base} -tAc "select pg_get_functiondef('public.fn_permisos_servicios'::regproc)" > /root/backups/${base}-fn_permisos_servicios-antes-${sello}.sql && ls -la /root/backups/${dump}`);
      if (r.code !== 0) throw new Error('Respaldo falló, no se toca nada: ' + r.stderr);
      console.log('Respaldo:', r.stdout.trim());
    }
    const r = modo === 'real'
      ? await ssh.execCommand(`${psql} -c "SET lock_timeout = '5s'" -1 -f ${remoto}`)
      : await ssh.execCommand(`${psql} -c "BEGIN" -c "SET LOCAL lock_timeout = '5s'" -f ${remoto} -c "select 'EN_TX: '||count(*) filter (where cantidad_en_uso>0)||' con en uso' from herramientas" -c "select 'PERMISO: '||(position('fn_salida_prestar_herramientas' in pg_get_functiondef('public.fn_permisos_servicios'::regproc))>0)" -c "ROLLBACK"`);
    await ssh.execCommand(`rm -f ${remoto}`);
    console.log(r.stdout.split('\n').filter((l) => /EN_TX|PERMISO/.test(l)).join('\n'));
    if (r.code !== 0 || /ERROR/.test(r.stderr)) throw new Error('psql: ' + r.stderr.trim());
    const despues = await ssh.execCommand(`${psql} -c "select count(*)||' herr | en uso '||coalesce(sum(cantidad_en_uso),0) from herramientas" -c "select 'columnas: '||string_agg(column_name, ',') from information_schema.columns where table_name='herramientas_prestamos' and column_name in ('salida_id','devuelto_por_id','devuelto_por_nombre')" -c "select 'permiso_ok: '||(position('fn_salida_prestar_herramientas' in pg_get_functiondef('public.fn_permisos_servicios'::regproc))>0)"`);
    console.log(`[${base}] después (${modo}):\n` + despues.stdout.trim());
    if (modo === 'ensayo') console.log('ENSAYO: se deshizo todo (ROLLBACK).');
  } finally {
    ssh.dispose();
  }
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
