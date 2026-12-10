-- =====================================================================================
-- HERRAMIENTAS EN SALIDAS (10/12/2026, aprobado por el dueño)
-- «En Herramientas solo se registran las herramientas y su cantidad. Quién se llevó y quién
--  devolvió una herramienta se registra en Salidas.»
--
-- Solo AGREGA: columnas nuevas en herramientas_prestamos, un trigger que calcula "en uso"
-- a partir de los préstamos PRESTADOS, dos funciones para Salidas y sus permisos.
-- Repetible (IF NOT EXISTS / CREATE OR REPLACE). Aplicar con:
--   psql -v ON_ERROR_STOP=1 -c "SET lock_timeout='5s'" -f herramientas-en-salidas.sql
-- =====================================================================================

ALTER TABLE public.herramientas_prestamos
  ADD COLUMN IF NOT EXISTS salida_id bigint REFERENCES public.salidas (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS devuelto_por_id bigint REFERENCES public.trabajadores (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS devuelto_por_nombre text;
CREATE INDEX IF NOT EXISTS idx_herramientas_prestamos_salida ON public.herramientas_prestamos (salida_id);

-- "En uso" ya no se suma/resta a mano: es la suma de lo PRESTADO de cada herramienta.
-- Así, si se borra una salida (sus préstamos caen en cascada) la herramienta vuelve sola a disponible.
CREATE OR REPLACE FUNCTION public.fn_herramienta_recalcular_en_uso(p_herramienta_id bigint)
RETURNS void LANGUAGE sql AS $$
  UPDATE public.herramientas h
     SET cantidad_en_uso = LEAST(h.cantidad_total, (
           SELECT coalesce(sum(p.cantidad), 0)::int FROM public.herramientas_prestamos p
            WHERE p.herramienta_id = h.id AND p.estado = 'PRESTADO')),
         updated_at = now()
   WHERE h.id = p_herramienta_id;
$$;

CREATE OR REPLACE FUNCTION public.fn_trg_herramientas_prestamos_en_uso()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM public.fn_herramienta_recalcular_en_uso(OLD.herramienta_id); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.herramienta_id IS DISTINCT FROM OLD.herramienta_id
     OR NEW.cantidad IS DISTINCT FROM OLD.cantidad OR NEW.estado IS DISTINCT FROM OLD.estado) THEN
    PERFORM public.fn_herramienta_recalcular_en_uso(NEW.herramienta_id);
  END IF;
  RETURN NULL;
END;
$$;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_herramientas_prestamos_en_uso') THEN
    DROP TRIGGER trg_herramientas_prestamos_en_uso ON public.herramientas_prestamos;
  END IF;
END $do$;
CREATE TRIGGER trg_herramientas_prestamos_en_uso
  AFTER INSERT OR UPDATE OR DELETE ON public.herramientas_prestamos
  FOR EACH ROW EXECUTE FUNCTION public.fn_trg_herramientas_prestamos_en_uso();

-- Las funciones viejas (botón Prestar que ya no existe) no deben sumar "en uso" dos veces: ahora lo hace el trigger.
CREATE OR REPLACE FUNCTION public.fn_prestar_herramienta(p_herramienta_id bigint, p_trabajador_id bigint, p_trabajador_nombre text, p_cantidad integer, p_fecha_esperada date DEFAULT NULL, p_notas text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_herr record; v_prestamo_id bigint;
BEGIN
  SELECT * INTO v_herr FROM public.herramientas WHERE id = p_herramienta_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Herramienta no encontrada.'; END IF;
  IF (v_herr.cantidad_total - v_herr.cantidad_en_uso) < p_cantidad THEN
    RAISE EXCEPTION 'Stock insuficiente disponible para préstamo (Disponibles: %)', (v_herr.cantidad_total - v_herr.cantidad_en_uso);
  END IF;
  INSERT INTO public.herramientas_prestamos (herramienta_id, trabajador_id, trabajador_nombre, cantidad, fecha_prestamo, fecha_esperada_devolucion, estado, notas)
  VALUES (p_herramienta_id, p_trabajador_id, p_trabajador_nombre, p_cantidad, now(), p_fecha_esperada, 'PRESTADO', p_notas)
  RETURNING id INTO v_prestamo_id;
  RETURN jsonb_build_object('success', true, 'prestamo_id', v_prestamo_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_devolver_herramienta(p_prestamo_id bigint, p_cantidad_devuelta integer DEFAULT NULL, p_notas text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_p record; v_cant integer;
BEGIN
  SELECT * INTO v_p FROM public.herramientas_prestamos WHERE id = p_prestamo_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Préstamo no encontrado.'; END IF;
  IF v_p.estado = 'DEVUELTO' THEN RAISE EXCEPTION 'Este préstamo ya fue devuelto.'; END IF;
  v_cant := LEAST(coalesce(p_cantidad_devuelta, v_p.cantidad), v_p.cantidad);
  IF v_cant < v_p.cantidad THEN
    UPDATE public.herramientas_prestamos SET cantidad = cantidad - v_cant WHERE id = p_prestamo_id;
    INSERT INTO public.herramientas_prestamos (herramienta_id, trabajador_id, trabajador_nombre, cantidad, fecha_prestamo, fecha_devolucion, estado, notas, salida_id)
    VALUES (v_p.herramienta_id, v_p.trabajador_id, v_p.trabajador_nombre, v_cant, v_p.fecha_prestamo, now(), 'DEVUELTO', nullif(p_notas, ''), v_p.salida_id);
  ELSE
    UPDATE public.herramientas_prestamos
       SET estado = 'DEVUELTO', fecha_devolucion = now(),
           notas = CASE WHEN p_notas IS NOT NULL AND p_notas <> '' THEN coalesce(notas || ' | ', '') || p_notas ELSE notas END
     WHERE id = p_prestamo_id;
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;

-- SALIDAS: registrar las herramientas que se lleva el personal.
-- p_items: [{ "herramienta_id": 1, "cantidad": 2, "trabajador_id": 8 }]
CREATE OR REPLACE FUNCTION public.fn_salida_prestar_herramientas(p_salida_id bigint, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_it jsonb; v_herr record; v_cant int; v_trab_id bigint; v_trab_nombre text; v_disp int; v_n int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.salidas WHERE id = p_salida_id) THEN RAISE EXCEPTION 'Salida no encontrada.'; END IF;
  FOR v_it IN SELECT * FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) LOOP
    v_cant := coalesce((v_it->>'cantidad')::int, 0);
    IF v_cant <= 0 THEN CONTINUE; END IF;
    SELECT * INTO v_herr FROM public.herramientas WHERE id = (v_it->>'herramienta_id')::bigint FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Herramienta no encontrada.'; END IF;
    IF v_herr.estado <> 'OPERATIVO' THEN RAISE EXCEPTION '«%» no está operativa (%).', v_herr.nombre, v_herr.estado; END IF;
    v_disp := v_herr.cantidad_total - (SELECT coalesce(sum(cantidad), 0)::int FROM public.herramientas_prestamos
                                        WHERE herramienta_id = v_herr.id AND estado = 'PRESTADO');
    IF v_disp < v_cant THEN RAISE EXCEPTION '«%»: solo hay % disponible(s).', v_herr.nombre, greatest(v_disp, 0); END IF;
    v_trab_id := nullif(v_it->>'trabajador_id', '')::bigint;
    SELECT nombre INTO v_trab_nombre FROM public.trabajadores WHERE id = v_trab_id;
    INSERT INTO public.herramientas_prestamos (herramienta_id, trabajador_id, trabajador_nombre, cantidad, fecha_prestamo, estado, salida_id)
    VALUES (v_herr.id, v_trab_id, coalesce(v_trab_nombre, 'Sin asignar'), v_cant, now(), 'PRESTADO', p_salida_id);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('success', true, 'registradas', v_n);
END;
$$;

-- SALIDAS: devolver herramientas (total o parcial), con quién las devolvió y la fecha.
-- p_items: [{ "prestamo_id": 5, "cantidad": 1 }]
CREATE OR REPLACE FUNCTION public.fn_salida_devolver_herramientas(p_salida_id bigint, p_items jsonb, p_trabajador_id bigint, p_fecha timestamptz)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_it jsonb; v_p record; v_cant int; v_nombre text; v_fecha timestamptz := coalesce(p_fecha, now()); v_n int := 0;
BEGIN
  SELECT nombre INTO v_nombre FROM public.trabajadores WHERE id = p_trabajador_id;
  FOR v_it IN SELECT * FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) LOOP
    v_cant := coalesce((v_it->>'cantidad')::int, 0);
    IF v_cant <= 0 THEN CONTINUE; END IF;
    SELECT * INTO v_p FROM public.herramientas_prestamos
     WHERE id = (v_it->>'prestamo_id')::bigint AND salida_id = p_salida_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Esa herramienta no pertenece a esta salida.'; END IF;
    IF v_p.estado <> 'PRESTADO' THEN RAISE EXCEPTION 'Esa herramienta ya fue devuelta.'; END IF;
    IF v_cant > v_p.cantidad THEN RAISE EXCEPTION 'Solo se llevó % y quieres devolver %.', v_p.cantidad, v_cant; END IF;
    IF v_cant < v_p.cantidad THEN
      UPDATE public.herramientas_prestamos SET cantidad = cantidad - v_cant WHERE id = v_p.id;
      INSERT INTO public.herramientas_prestamos (herramienta_id, trabajador_id, trabajador_nombre, cantidad, fecha_prestamo,
             fecha_devolucion, estado, salida_id, devuelto_por_id, devuelto_por_nombre)
      VALUES (v_p.herramienta_id, v_p.trabajador_id, v_p.trabajador_nombre, v_cant, v_p.fecha_prestamo,
              v_fecha, 'DEVUELTO', p_salida_id, p_trabajador_id, v_nombre);
    ELSE
      UPDATE public.herramientas_prestamos
         SET estado = 'DEVUELTO', fecha_devolucion = v_fecha, devuelto_por_id = p_trabajador_id, devuelto_por_nombre = v_nombre
       WHERE id = v_p.id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('success', true, 'devueltas', v_n);
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_salida_prestar_herramientas(bigint, jsonb) TO anon;
GRANT EXECUTE ON FUNCTION public.fn_salida_devolver_herramientas(bigint, jsonb, bigint, timestamptz) TO anon;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_anon') THEN
    GRANT EXECUTE ON FUNCTION public.fn_salida_prestar_herramientas(bigint, jsonb) TO web_anon;
    GRANT EXECUTE ON FUNCTION public.fn_salida_devolver_herramientas(bigint, jsonb, bigint, timestamptz) TO web_anon;
  END IF;
END $do$;

-- Permisos: las dos funciones nuevas con «salidas_crear» (como el resto de Salidas) y la lista de
-- herramientas/préstamos se puede LEER también con «salidas_ver» (Nueva salida y el detalle la muestran).
-- Se edita la definición en vivo (la que tenga la base) en vez de reescribirla entera.
DO $do$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.fn_permisos_servicios'::regproc);
  IF position('fn_salida_prestar_herramientas' in d) = 0 THEN
    -- Se ancla en la línea de Salidas que termina en «) THEN ARRAY['salidas_crear']» (existe en las 3 bases,
    -- aunque Evicamp no tenga todavía las rutas de fusión). Solo la primera coincidencia.
    IF position(''') THEN ARRAY[''salidas_crear'']' in d) = 0 THEN
      RAISE EXCEPTION 'fn_permisos_servicios no tiene la línea esperada de Salidas; revisar a mano.';
    END IF;
    d := regexp_replace(d, $r$'\) THEN ARRAY\['salidas_crear'\]$r$,
                        $r$', '/rpc/fn_salida_prestar_herramientas', '/rpc/fn_salida_devolver_herramientas') THEN ARRAY['salidas_crear']$r$);
    d := replace(d, '''/vehiculos_mantenimientos'') THEN ARRAY[''herramientas_ver'']',
                    '''/vehiculos_mantenimientos'') THEN ARRAY[''herramientas_ver'', ''salidas_ver'']');
    EXECUTE d;
  END IF;
END $do$;

-- Recalcular "en uso" de todas las herramientas con lo PRESTADO (dueño: empezar limpio; lo viejo sin
-- registro de quién lo tiene queda disponible).
SELECT public.fn_herramienta_recalcular_en_uso(id) FROM public.herramientas;
