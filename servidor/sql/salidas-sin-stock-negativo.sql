-- =====================================================================================
-- SALIDAS SIN STOCK NEGATIVO (11/12/2026, dueño: «hay productos agotados y en Salidas igual me deja
-- ingresarlos y guardarlos como si todavía hubiera; es un error crítico»).
-- Antes: fn_registrar_salida y fn_descontar_stock_salida (la usa fn_editar_salida) descontaban aunque no
-- hubiera, dejando el producto en negativo. Ahora, si lo pedido pasa el stock, la salida NO se guarda
-- (toda la operación se deshace) y la pantalla muestra el mensaje.
-- Se edita la definición actual de cada base (pg_get_functiondef + replace): solo AGREGA el control, no
-- cambia nada más. Repetible: si ya tiene el control, no hace nada. No toca datos.
-- =====================================================================================
DO $do$
DECLARE
  v_def text;
  v_nueva text;
BEGIN
  -- 1) Salida nueva
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'fn_registrar_salida';
  IF v_def IS NULL THEN RAISE EXCEPTION 'No existe fn_registrar_salida'; END IF;
  IF position('Stock insuficiente' IN v_def) = 0 THEN
    v_nueva := regexp_replace(v_def,
      '(SELECT coalesce\(quantity, 0\) INTO v_stock FROM public\.products WHERE id = v_prod_id FOR UPDATE;)',
      E'\\1\n        IF v_qty > v_stock + 0.0001 THEN\n          RAISE EXCEPTION ''Stock insuficiente de «%»: hay %, se quiere sacar %. La salida NO se guardó.'', v_desc, trim_scale(v_stock), trim_scale(v_qty);\n        END IF;');
    IF v_nueva = v_def THEN RAISE EXCEPTION 'fn_registrar_salida: no se encontró dónde poner el control'; END IF;
    EXECUTE v_nueva;
  END IF;

  -- 2) Editar salida (sube la cantidad o agrega material): descuenta con fn_descontar_stock_salida
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'fn_descontar_stock_salida';
  IF v_def IS NULL THEN RAISE EXCEPTION 'No existe fn_descontar_stock_salida'; END IF;
  IF position('Stock insuficiente' IN v_def) = 0 THEN
    v_nueva := regexp_replace(v_def,
      '(SELECT coalesce\(quantity, 0\) INTO v_stock FROM public\.products WHERE id = p_product_id FOR UPDATE;\s*IF NOT FOUND THEN RETURN; END IF;)',
      E'\\1\n  IF p_cantidad > v_stock + 0.0001 THEN\n    RAISE EXCEPTION ''Stock insuficiente de «%»: hay %, se quiere sacar % más. No se guardó.'', p_descripcion, trim_scale(v_stock), trim_scale(p_cantidad);\n  END IF;');
    IF v_nueva = v_def THEN RAISE EXCEPTION 'fn_descontar_stock_salida: no se encontró dónde poner el control'; END IF;
    EXECUTE v_nueva;
  END IF;
END $do$;
