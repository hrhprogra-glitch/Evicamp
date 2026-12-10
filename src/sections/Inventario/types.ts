export interface Product {
  id: string;
  name: string;
  price: number;
  cost: number;
  quantity: number;
  minStock: number;
  code: string;
  barcode: string;
  category: string;
  /** 10/12/2026: otras categorías además de la principal (products.categorias_extra). */
  categoriasExtra?: string[];
  unit: string;
  imageUrl?: string | null;
  image_url?: string | null;
  control_type?: string;
  vencimiento?: string | null; // el más cercano de sus lotes con stock (filtros Vencidos / Vencen en 30 días)
  vendido30?: number;           // fase 2.4: unidades vendidas en 30 días (undefined = no se pudo saber)
  ultimaVenta?: string | null;  // fecha de su última venta (sin las anuladas)
  preciosCantidad?: { desde: number; precio: number }[]; // fase 1.3: "desde N → precio" (products.precios_cantidad)
  precioMayorista?: number;                               // fase 4.4: precio preferencial para clientes mayoristas
  // Fase 3: búsquedas avanzadas y ubicación en tienda
  marca?: string | null;
  modelo?: string | null;
  medida?: string | null;
  laboratorio?: string | null;
  ubicacion?: string | null;
  // Fase 6: control de series/IMEI y garantías
  controlaSeries?: boolean;
  mesesGarantia?: number;
  // Fase 11.2: impuesto del producto para boletas/facturas y bolsas plásticas (ICBPER)
  tipoIgv?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO';
  esBolsa?: boolean;
  activo?: boolean;              // false = eliminado (products.is_active = 0); undefined = activo
  // Fase 7: tallas y colores (variantes con stock propio)
  tieneVariantes?: boolean;
  variantes?: ProductVariant[];
  stockBase?: number;                                               // stock propio/lotes general (además de sus variantes)
  variantId?: string | number;                                      // id de variante en la caja
  variantName?: string | null;                                      // "Talla M / Negro"
  // Fase 8: recetas, combos y producción
  tipoCompuesto?: 'ESTANDAR' | 'COMBO' | 'RECETA';
  costoAdicionalProduccion?: number;
  recetas?: ProductRecipeItem[];
  // Fase 1.2: presentaciones (caja, paquete…) y, en la Caja, la presentación vendida como otro "producto"
  presentaciones?: { unidad: string; factor: number; precio: number; barcode?: string | null }[];
  productoId?: string;                                              // el producto real (si esto es una presentación o variante)
  presentacion?: { nombre: string; factor: number; codigo: string }; // "CAJA x12", trae 12, código SUNAT BX
}

export interface ProductVariant {
  id: string | number;
  product_id: string | number;
  nombre_variante: string;
  talla?: string | null;
  color?: string | null;
  barcode?: string | null;
  code?: string | null;
  price?: number | null;
  precio_mayorista?: number | null;
  cost_price?: number | null;
  quantity: number;
  min_stock?: number | null;
  is_active?: number;
}

export interface ProductRecipeItem {
  id?: string | number;
  parent_product_id?: string | number;
  component_product_id: string | number;
  component_variant_id?: string | number | null;
  quantity: number;
  component_name?: string;
  component_variant_name?: string | null;
  component_unit?: string;
  component_cost?: number;
  component_stock?: number;
}

