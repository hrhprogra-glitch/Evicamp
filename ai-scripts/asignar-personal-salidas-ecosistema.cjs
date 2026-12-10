// Ecosistema: agrega el personal a las salidas migradas que no tienen personal (columna «Personal» con «-»).
// El nombre ya estaba en `salidas.usuario` (importado de Supabase). SOLO AGREGA filas en `salida_trabajadores`;
// no borra ni cambia nada de las salidas. Aprobado por el dueño el 10/12/2026 (alias confirmados; las 10 sin
// nombre y la que dice «venta» quedan sin personal). Regla del sistema: el 1.º RESPONSABLE, los demás AYUDANTE.
//
// Uso:
//   node ai-scripts/asignar-personal-salidas-ecosistema.cjs propuesta.json ensayo   -> hace todo y ROLLBACK
//   node ai-scripts/asignar-personal-salidas-ecosistema.cjs propuesta.json real     -> respaldo + inserta + archivo para deshacer
const fs = require('fs');
const path = require('path');
const { NodeSSH } = require('node-ssh');
const { conexionVps } = require('./vps.cjs');

const [archivo, modo] = process.argv.slice(2);
if (!archivo || !['ensayo', 'real'].includes(modo)) {
  console.error('Uso: node ai-scripts/asignar-personal-salidas-ecosistema.cjs <propuesta.json> <ensayo|real>');
  process.exit(1);
}
const { filas } = JSON.parse(fs.readFileSync(archivo, 'utf8'));
const valores = [];
for (const f of filas) {
  if (!['DIRECTO', 'CONFIRMAR'].includes(f.caso)) continue;
  f.personal.forEach((p, i) => valores.push(`(${Number(f.salida_id)}, ${Number(p.trabajador_id)}, '${p.rol === 'RESPONSABLE' ? 'RESPONSABLE' : 'AYUDANTE'}', ${i})`));
}
const salidasPropuestas = new Set(filas.filter((f) => ['DIRECTO', 'CONFIRMAR'].includes(f.caso)).map((f) => f.salida_id)).size;
console.log(`Propuesta: ${salidasPropuestas} salidas, ${valores.length} asignaciones. Modo: ${modo}`);

const sql = `\\set ON_ERROR_STOP on
SET lock_timeout = '5s';
SET statement_timeout = '60s';
BEGIN;
CREATE TEMP TABLE _propuesta (salida_id bigint, trabajador_id bigint, rol text, orden int) ON COMMIT DROP;
INSERT INTO _propuesta VALUES
${valores.join(',\n')};
-- Solo salidas que SIGUEN sin personal ahora mismo (si alguien cargó personal mientras tanto, no se toca)
CREATE TEMP TABLE _agregados ON COMMIT DROP AS
WITH ins AS (
  INSERT INTO public.salida_trabajadores (salida_id, trabajador_id, rol)
  SELECT p.salida_id, p.trabajador_id, p.rol
  FROM _propuesta p
  JOIN public.salidas s ON s.id = p.salida_id
  JOIN public.trabajadores t ON t.id = p.trabajador_id
  WHERE NOT EXISTS (SELECT 1 FROM public.salida_trabajadores x WHERE x.salida_id = p.salida_id)
  ORDER BY p.salida_id, p.orden
  RETURNING id, salida_id
) SELECT * FROM ins;
SELECT 'AGREGADAS', count(*), count(DISTINCT salida_id) FROM _agregados;
SELECT 'IDS', string_agg(id::text, ',' ORDER BY id) FROM _agregados;
SELECT 'SIN_PERSONAL_DESPUES', count(*) FROM public.salidas s WHERE NOT EXISTS (SELECT 1 FROM public.salida_trabajadores x WHERE x.salida_id = s.id);
SELECT 'POR_ROL', rol, count(*) FROM public.salida_trabajadores WHERE id IN (SELECT id FROM _agregados) GROUP BY rol;
${modo === 'real' ? 'COMMIT;' : 'ROLLBACK;'}
`;

(async () => {
  const ssh = new NodeSSH();
  await ssh.connect(conexionVps);
  try {
    const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    if (modo === 'real') {
      const dump = `ecosistema-salidas-antes-personal-${sello}.dump`;
      const r = await ssh.execCommand(`runuser -u postgres -- pg_dump -Fc -d ecosistema -t public.salidas -t public.salida_trabajadores -f /tmp/${dump} && mkdir -p /root/backups && mv /tmp/${dump} /root/backups/ && ls -la /root/backups/${dump}`);
      if (r.code !== 0) throw new Error('Respaldo falló, no se toca nada: ' + r.stderr);
      console.log('Respaldo:', r.stdout.trim());
    }
    const remoto = `/tmp/personal-salidas-${sello}.sql`;
    fs.writeFileSync(path.join(__dirname, '..', 'tmp-personal-salidas.sql'), sql);
    await ssh.putFile(path.join(__dirname, '..', 'tmp-personal-salidas.sql'), remoto);
    fs.unlinkSync(path.join(__dirname, '..', 'tmp-personal-salidas.sql'));
    await ssh.execCommand(`chmod 644 ${remoto}`);
    const r = await ssh.execCommand(`runuser -u postgres -- psql -d ecosistema -tA -F ' | ' -f ${remoto}; rm -f ${remoto}`);
    const salida = r.stdout.split('\n').filter((l) => /^(AGREGADAS|SIN_PERSONAL|POR_ROL|IDS)/.test(l));
    for (const l of salida) if (!l.startsWith('IDS')) console.log(l);
    if (r.stderr.trim()) console.log('[psql]', r.stderr.trim());
    if (r.code !== 0 || /ERROR/.test(r.stderr)) throw new Error('psql terminó con error; la transacción no se aplicó');
    if (modo === 'real') {
      const ids = (salida.find((l) => l.startsWith('IDS')) || '').split(' | ')[1] || '';
      const deshacer = path.join(__dirname, '..', 'servidor', 'sql', `deshacer-personal-salidas-ecosistema-${sello}.sql`);
      fs.writeFileSync(deshacer, `-- Quita EXACTAMENTE el personal agregado el ${sello} a salidas migradas de ecosistema.\n`
        + `-- Aplicar solo si el dueño lo pide: psql -d ecosistema -v ON_ERROR_STOP=1 -f este_archivo.sql\nSET lock_timeout = '5s';\n`
        + (ids ? `DELETE FROM public.salida_trabajadores WHERE id IN (${ids});\n` : '-- (no se agregó nada)\n'));
      console.log('Archivo para deshacer:', deshacer);
    } else {
      console.log('ENSAYO: todo se deshizo (ROLLBACK). No cambió nada en la base.');
    }
  } finally {
    ssh.dispose();
  }
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
