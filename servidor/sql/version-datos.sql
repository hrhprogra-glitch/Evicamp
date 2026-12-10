-- =====================================================================================
-- VERSIÓN DE LOS DATOS (10/12/2026, pedido del dueño)
-- «Cuando agrego algo en una computadora y voy a la otra no lo veo hasta refrescar; agregué una salida, no la
--  vi, la volví a hacer y salió doble.» Cada PC pregunta cada ~5 s «¿cambió algo?» con esta función y, si
-- cambió la parte que tiene abierta, recarga esa lista sola.
-- Se usan los CONTADORES que PostgreSQL ya lleva por tabla (filas insertadas/cambiadas/borradas): leerlos no
-- escribe nada ni bloquea a nadie (importante para la caja de Evicamp con varias PCs vendiendo a la vez).
-- Solo AGREGA una función de lectura. Repetible.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.fn_version_datos()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(jsonb_object_agg(g.grupo, g.v), '{}'::jsonb)
  FROM (
    SELECT m.grupo, sum(coalesce(s.n_tup_ins, 0) + coalesce(s.n_tup_upd, 0) + coalesce(s.n_tup_del, 0))::bigint AS v
    FROM (VALUES
      ('salidas', 'salidas'), ('salida_items', 'salidas'), ('salida_trabajadores', 'salidas'),
      ('salida_devoluciones', 'salidas'), ('salida_fusiones', 'salidas'), ('salida_fusion_items', 'salidas'),
      ('herramientas_prestamos', 'salidas'),
      ('products', 'inventario'), ('batches', 'inventario'), ('product_variants', 'inventario'), ('categories', 'inventario'),
      ('compras', 'compras'), ('compras_detalle', 'compras'),
      ('customers', 'clientes'), ('bienes_cliente', 'clientes'), ('grupos_clientes', 'clientes'),
      ('agenda_trabajos', 'agenda'), ('agenda_trabajadores', 'agenda'),
      ('cotizaciones', 'encargos'), ('cotizacion_detalles', 'encargos'), ('cotizacion_pagos', 'encargos'),
      ('pedidos_clientes', 'encargos'), ('pedido_detalles', 'encargos'),
      ('taller_ordenes', 'taller'), ('taller_repuestos', 'taller'), ('taller_pagos', 'taller'),
      ('pagos_empresa', 'pagos'),
      ('herramientas', 'activos'), ('vehiculos', 'activos'), ('vehiculos_mantenimientos', 'activos'),
      ('trabajadores', 'trabajadores')
    ) AS m(tabla, grupo)
    LEFT JOIN pg_stat_user_tables s ON s.schemaname = 'public' AND s.relname = m.tabla
    GROUP BY m.grupo
  ) g;
$$;

GRANT EXECUTE ON FUNCTION public.fn_version_datos() TO anon;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_anon') THEN
    GRANT EXECUTE ON FUNCTION public.fn_version_datos() TO web_anon;
  END IF;
END $do$;
