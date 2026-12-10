// Ecosistema (10/12/2026, aprobado por el dueño):
//  1) Quita de la NOTA de las salidas migradas el texto técnico «Importado de Supabase grupo <uuid>»
//     (salía en el detalle y se imprimía en el ticket). El resto de la nota se conserva.
//  2) Pasa a FINALIZADO las salidas migradas que siguen EN_PROCESO pero ya tienen TODO devuelto
//     (lo mismo que hace fn_cambiar_estado_salida: solo cambia el estado).
// Solo UPDATE de `observaciones` y `estado` en `salidas`. Respaldo + archivo para deshacer con los valores originales.
//
// Uso: node ai-scripts/limpiar-salidas-migradas-ecosistema.cjs <ensayo|real>
const fs = require('fs');
const path = require('path');
const { NodeSSH } = require('node-ssh');
const { conexionVps } = require('./vps.cjs');

const modo = process.argv[2];
if (!['ensayo', 'real'].includes(modo)) { console.error('Uso: ... <ensayo|real>'); process.exit(1); }

const sql = `\\set ON_ERROR_STOP on
SET lock_timeout = '5s';
SET statement_timeout = '60s';
BEGIN;
CREATE TEMP TABLE _antes ON COMMIT DROP AS
  SELECT id, codigo, estado, observaciones FROM public.salidas
  WHERE observaciones ~ 'Importado de Supabase grupo'
     OR (codigo LIKE 'SAL-MIG-%' AND estado = 'EN_PROCESO'
         AND EXISTS (SELECT 1 FROM public.salida_items i WHERE i.salida_id = salidas.id)
         AND NOT EXISTS (SELECT 1 FROM public.salida_items i WHERE i.salida_id = salidas.id AND coalesce(i.cantidad_devuelta,0) < i.cantidad));
SELECT 'ANTES_JSON', json_agg(json_build_object('id', id, 'estado', estado, 'obs', observaciones) ORDER BY id) FROM _antes;

UPDATE public.salidas s
   SET observaciones = nullif(btrim(regexp_replace(regexp_replace(s.observaciones,
         '\\s*\\|?\\s*Importado de Supabase grupo [0-9a-fA-F-]+', '', 'g'), '^\\s*\\|\\s*', '')), '')
 WHERE s.observaciones ~ 'Importado de Supabase grupo';
SELECT 'NOTAS_LIMPIAS', count(*) FROM _antes a JOIN public.salidas s ON s.id = a.id WHERE a.observaciones IS DISTINCT FROM s.observaciones;

UPDATE public.salidas s SET estado = 'FINALIZADO'
 WHERE s.codigo LIKE 'SAL-MIG-%' AND s.estado = 'EN_PROCESO'
   AND EXISTS (SELECT 1 FROM public.salida_items i WHERE i.salida_id = s.id)
   AND NOT EXISTS (SELECT 1 FROM public.salida_items i WHERE i.salida_id = s.id AND coalesce(i.cantidad_devuelta,0) < i.cantidad);
SELECT 'FINALIZADAS', string_agg(s.codigo, ', ' ORDER BY s.codigo) FROM _antes a JOIN public.salidas s ON s.id = a.id WHERE a.estado <> s.estado;

SELECT 'QUEDAN_CON_TEXTO', count(*) FROM public.salidas WHERE observaciones ~ 'Supabase';
SELECT 'EJEMPLO', s.codigo, replace(coalesce(a.observaciones,''), E'\\n', ' / '), ' => ', replace(coalesce(s.observaciones,'(vacía)'), E'\\n', ' / ')
  FROM _antes a JOIN public.salidas s ON s.id = a.id
 WHERE s.codigo IN ('SAL-MIG-00386','SAL-MIG-00392','SAL-MIG-00001','SAL-MIG-00322') ORDER BY s.codigo;
${modo === 'real' ? 'COMMIT;' : 'ROLLBACK;'}
`;

(async () => {
  const ssh = new NodeSSH();
  await ssh.connect(conexionVps);
  try {
    const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    if (modo === 'real') {
      const dump = `ecosistema-salidas-antes-limpiar-notas-${sello}.dump`;
      const r = await ssh.execCommand(`runuser -u postgres -- pg_dump -Fc -d ecosistema -t public.salidas -f /tmp/${dump} && mv /tmp/${dump} /root/backups/ && ls -la /root/backups/${dump}`);
      if (r.code !== 0) throw new Error('Respaldo falló, no se toca nada: ' + r.stderr);
      console.log('Respaldo:', r.stdout.trim());
    }
    const local = path.join(__dirname, '..', 'tmp-limpiar-salidas.sql');
    const remoto = `/tmp/limpiar-salidas-${sello}.sql`;
    fs.writeFileSync(local, sql);
    await ssh.putFile(local, remoto);
    fs.unlinkSync(local);
    await ssh.execCommand(`chmod 644 ${remoto}`);
    const r = await ssh.execCommand(`runuser -u postgres -- psql -d ecosistema -tA -F ' | ' -f ${remoto}; rm -f ${remoto}`);
    if (r.stderr.trim()) console.log('[psql]', r.stderr.trim());
    if (r.code !== 0 || /ERROR/.test(r.stderr)) throw new Error('psql terminó con error; no se aplicó nada');
    const lineas = r.stdout.split('\n');
    for (const l of lineas) if (/^(NOTAS_LIMPIAS|FINALIZADAS|QUEDAN_CON_TEXTO|EJEMPLO)/.test(l)) console.log(l);
    if (modo === 'real') {
      const antes = JSON.parse((lineas.find((l) => l.startsWith('ANTES_JSON')) || '').split(' | ').slice(1).join(' | ') || '[]');
      const lit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
      const deshacer = path.join(__dirname, '..', 'servidor', 'sql', `deshacer-limpiar-salidas-ecosistema-${sello}.sql`);
      fs.writeFileSync(deshacer, `-- Devuelve nota y estado ORIGINALES de las ${antes.length} salidas tocadas el ${sello} en ecosistema.\n`
        + `-- Aplicar solo si el dueño lo pide: psql -d ecosistema -v ON_ERROR_STOP=1 -f este_archivo.sql\nSET lock_timeout = '5s';\nBEGIN;\n`
        + antes.map((a) => `UPDATE public.salidas SET estado = ${lit(a.estado)}, observaciones = ${lit(a.obs)} WHERE id = ${Number(a.id)};`).join('\n')
        + '\nCOMMIT;\n');
      console.log('Archivo para deshacer:', deshacer, `(${antes.length} salidas)`);
    } else {
      console.log('ENSAYO: todo se deshizo (ROLLBACK). No cambió nada en la base.');
    }
  } finally {
    ssh.dispose();
  }
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
