-- =====================================================================================
-- VARIAS CATEGORÍAS POR PRODUCTO (10/12/2026, pedido del dueño)
-- «Un producto debe poder estar en más de una categoría: ej. ACCESORIOS PVC (codo, tee, unión) y
--  también su propia categoría CODO o TEE.»
-- La categoría principal sigue en products.category (nada de lo existente cambia). Las demás van en
-- products.categorias_extra (lista de textos). Solo AGREGA una columna. Repetible.
-- ⚠️ Aplicar en TODAS las bases ANTES de subir pantallas: la lista de columnas de productos la pide.
-- =====================================================================================
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS categorias_extra text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_products_categorias_extra ON public.products USING gin (categorias_extra);
