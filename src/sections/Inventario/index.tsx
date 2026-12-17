import { diasParaVencer, estaVencido, vencePronto } from '../../utils/vencimiento';
import { filaEnMedio } from '../../utils/flechasEspaciales';
import { BOTONES_INVENTARIO } from './tecladoInventario';
import { escalasValidas } from '../../utils/preciosCantidad';
import { presentacionesValidas } from '../../utils/presentaciones';
import { traerTodo } from '../../utils/traerTodo';
import { buscarYOrdenar } from '../../utils/busqueda';
import React, { useState, useEffect, useMemo } from 'react';
import { useCambiosEn } from '../../utils/cambiosDatos';
import { Package, Layers, Box, AlertTriangle, LayoutGrid, Plus, Database, Activity, Users, ShoppingCart, ChefHat, ArrowRightLeft, Wrench } from 'lucide-react';
import { supabase } from '../../db/supabase';
import { usePermiso, avisarSinPermiso } from '../../utils/permisos';
import { useConexion } from '../../layout/BarraConexion';
import type { Product } from './types';
import { COLUMNAS_PRODUCTO, fotoDeCache, sincronizarFotosFaltantes } from '../../utils/cacheFotos';

// Componentes importados
import { FiltrosInventario } from './components/FiltrosInventario';
import { TablaProductos } from './components/TablaProductos';
import { ModalProducto } from './components/ModalProducto';
import { TablaLotes } from './components/TablaLotes';
import { ModalGestionProveedores } from './components/ModalGestionProveedores';
import { ModalLote } from './components/ModalLote';
import { ModalHistorialLotes, type ProductoHistorial } from './components/ModalHistorialLotes';
import { ModalEtiqueta } from './components/ModalEtiqueta';
import { PanelCompras, inicioCompras } from './components/PanelCompras';
import { ModalProduccion } from './components/ModalProduccion';
import { ModalTraspaso } from './components/ModalTraspaso';
// Talleres y servicios (SiuMax Nego, paso 3d; de SiuMax Servic): herramientas que se prestan y vehículos
import { Activos } from './components/Activos/Activos';
import { useTiposNegocio } from '../../utils/tiposNegocio';

import { cacheInventarioMemoria, setCacheInventario } from '../../utils/cacheModulos';

interface InventarioProps {
  onNavigate?: (view: string) => void;
}
export const Inventario: React.FC<InventarioProps> = ({ onNavigate }) => {
  // Pestaña abierta: se recuerda al ir a otra sección y volver (mientras dure la sesión del navegador)
  // 'ACTIVOS' = Herramientas y vehículos: solo con "Talleres y servicios" (si no, se ve Productos)
  const conServicios = useTiposNegocio().includes('servicios');
  const verHerramientas = usePermiso('herramientas_ver') && conServicios;
  const [vistaElegida, setVistaActivaEstado] = useState<'PRODUCTOS' | 'LOTES' | 'COMPRAS' | 'ACTIVOS'>(() => {
    try { const v = sessionStorage.getItem('inventario_vista'); return v === 'LOTES' || v === 'COMPRAS' || v === 'ACTIVOS' ? v : 'PRODUCTOS'; } catch { return 'PRODUCTOS'; }
  });
  const vistaActiva = vistaElegida === 'ACTIVOS' && !verHerramientas ? 'PRODUCTOS' : vistaElegida;
  const setVistaActiva = (v: 'PRODUCTOS' | 'LOTES' | 'COMPRAS' | 'ACTIVOS') => {
    setVistaActivaEstado(v);
    try { sessionStorage.setItem('inventario_vista', v); } catch { /* sin almacenamiento */ }
  };
  // En la vista Compras no están el buscador ni los filtros de Productos: ↓ desde la cabecera baja a lo de la fila de
  // Compras (buscador · filtro · Nueva lista, 13/11/2026) que queda justo debajo (pedido del dueño 05/11/2026)
  const bajarACompras = (origen: HTMLElement) => {
    if (vistaActiva !== 'COMPRAS') return false;
    const fila = Array.from(document.querySelectorAll<HTMLElement>('#buscador-compras, #filtro-compras, #btn-nueva-compra'))
      .filter((el) => el.getClientRects().length > 0);
    if (!fila.length) return false;
    const centro = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
    const x = centro(origen);
    fila.sort((a, b) => Math.abs(centro(a) - x) - Math.abs(centro(b) - x))[0].focus();
    return true;
  };
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isModalProveedoresOpen, setIsModalProveedoresOpen] = useState(false);
  // Permisos de almacén (el servidor también los exige)
  const puedeEditarProductos = usePermiso('almacen_crear_editar_productos');
  const puedeEliminarProductos = usePermiso('almacen_eliminar_productos');
  const puedeIngresarLotes = usePermiso('almacen_ingresar_lotes');
  const puedeProveedores = usePermiso('almacen_gestionar_proveedores');
  // Solo 'Recibir pedidos' (sin ver stock): entra únicamente a la pestaña Compras, sin productos, lotes ni costos
  const verStock = usePermiso('almacen_ver_stock');
  const recibePedidos = usePermiso('compras_recibir');
  const enviaPedidos = usePermiso('compras_enviar'); // enviar / imprimir pedidos
  const soloCompras = !verStock && (recibePedidos || enviaPedidos);
  useEffect(() => { if (soloCompras && vistaActiva !== 'COMPRAS') setVistaActiva('COMPRAS'); }, [soloCompras, vistaActiva]);
  const { enLinea } = useConexion(); // sin internet: aviso de qué se puede hacer (src/utils/sinInternet.ts)
  const [mermaAEditar, setMermaAEditar] = useState<any>(null);
  const [isModalLoteOpen, setIsModalLoteOpen] = useState(false); // <-- ESTADO DEL NUEVO MODAL
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [preselectedLoteProduct, setPreselectedLoteProduct] = useState<Product | null>(null);
  const [nuevoLoteRealtime, setNuevoLoteRealtime] = useState<any>(null);
  const [loteToEdit, setLoteToEdit] = useState<any>(null);
  const [products, setProducts] = useState<Product[]>(() => cacheInventarioMemoria?.products || []);
  const [loading, setLoading] = useState(() => !cacheInventarioMemoria);
  const [dbCategories, setDbCategories] = useState<string[]>(() => cacheInventarioMemoria?.dbCategories || []);
  const [refreshLotesKey, setRefreshLotesKey] = useState(0); // 🛡️ EVICAMP: Llave maestra para forzar actualización de Lotes
  const [refreshProductsKey, setRefreshProductsKey] = useState(0); // Recarga para producción y recetas
  // 10/12/2026: lo que otra PC cambia aparece solo, sin refrescar (utils/cambiosDatos.ts).
  // Lista pesada: como mucho una recarga cada 15 s (sin pantalla de «cargando»: ya hay copia en memoria).
  useCambiosEn(['inventario', 'compras'], () => setRefreshProductsKey((k) => k + 1), 15000);
  const [isModalProduccionOpen, setIsModalProduccionOpen] = useState(false);
  const [productoParaProduccion, setProductoParaProduccion] = useState<Product | null>(null);
  const [produccionParaCambiar, setProduccionParaCambiar] = useState(false); // abierta desde Editar producto
  const [isModalTraspasoOpen, setIsModalTraspasoOpen] = useState(false);

  // ESTADOS DE LOS FILTROS
  const [searchQuery, setSearchQuery] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [filtroOrden, setFiltroOrden] = useState('RECIENTES');

  // ESTADO DE LA PAGINACIÓN
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 50; // <--- Cortamos de 50 en 50

  // Reiniciar a la página 1 si el usuario usa un filtro o busca algo
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filtroCategoria, filtroEstado, filtroOrden]);

  useEffect(() => {
    const fetchInventory = async () => {
      if (!cacheInventarioMemoria) setLoading(true);
      try {
        // [ RETORNO TÉCNICO ]: Consultas paralelas independientes para blindar la carga de datos y evitar colisiones SQL
        const [ 
          { data: productsData, error: productsError }, 
          { data: batchesData, error: batchesError },
          { data: variantsData, error: variantsError }, // fase 7: variantes con stock propio
          { data: catData, error: catError }, // 🔥 NUEVO: Traemos tu tabla
          { data: ventasData } // fase 2.4: lo vendido en 30 días (filtro "Sin ventas" y "Sugerir pedido" de Compras)
        ] = await Promise.all([
          // 🛡️ EVICAMP: Solo descargar productos activos para evitar productos fantasma (últimos primero)
          traerTodo(() => supabase.from('products').select(COLUMNAS_PRODUCTO).eq('is_active', 1).order('id', { ascending: false })),
          // Con la fecha de vencimiento (filtros Vencidos / Vencen en 30 días)
          traerTodo(() => supabase.from('batches').select('id, product_id, quantity, cost_unit, expiration_date').order('id', { ascending: false })),
          traerTodo(() => supabase.from('product_variants').select('*').eq('is_active', 1).order('id', { ascending: true })),
          supabase.from('categories').select('name'), // 🔥 CONEXIÓN A TU TABLA
          // Por GET (sin internet sirve la copia). La misma llamada va en la precarga (precargaSinInternet.ts)
          supabase.rpc('fn_ventas_por_producto', { p_dias: 30 }, { get: true }),
        ]);
        // Si falla (ej. sin copia sin internet), los productos se muestran igual, sin esos datos
        const ventas = new Map(((ventasData as { product_id: number; vendido: number; ultima_venta: string | null }[] | null) || [])
          .map((v) => [String(v.product_id), v]));

        if (productsError) throw productsError;
        if (batchesError) throw batchesError;
        if (variantsError) console.error("Error cargando variantes:", variantsError);
        if (catError) console.error("Error cargando categorías:", catError); // 🔥 NUEVO: Ahora sí leemos el error

        const variantesPorProducto = new Map<number | string, any[]>();
        (variantsData || []).forEach((v: any) => {
          const pid = v.product_id;
          if (!variantesPorProducto.has(pid)) variantesPorProducto.set(pid, []);
          variantesPorProducto.get(pid)!.push(v);
        });

        if (catData) {
          setDbCategories(catData.map((c: any) => c.name?.trim().toUpperCase()).filter(Boolean));
        }
        
        if (productsData) {
          const mapeados: Product[] = productsData.map((p: any) => {
            // Detección directa y rápida de Consumo sin congelar la pantalla procesando texto
            const TIPOS_CONSUMO = ['CONSUMO', 'SERVICE', 'USO INTERNO', 'CONSUMPTION'];
            const esConsumo = [p.unit, p.control_type, p.weight_unit]
              .some(v => TIPOS_CONSUMO.includes(String(v ?? '').trim().toUpperCase()));

            // [ SUMA GLOBAL ]: Filtramos los lotes de este producto
            const lotesDelProducto = batchesData?.filter(b => b.product_id === p.id) || [];
            
            // [ COSTO RECIENTE ]: Ordenamos por ID de forma NUMÉRICA para obtener el costo del lote más nuevo.
            const loteMasReciente = lotesDelProducto.length > 0
              ? [...lotesDelProducto].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
              : null;
            // [ RETORNO TÉCNICO ]: Si el producto tiene seguimiento por lotes, la suma debe ser 0 si no hay lotes.
            // Solo mostramos p.quantity si el producto es de "Consumo" o no usa lotes.
            const stockRealGlobal = lotesDelProducto.length > 0
              ? lotesDelProducto.reduce((total: number, lote: any) => total + (Number(lote.quantity) || 0), 0)
              : 0; // <--- Cambiamos el fallback a 0

            const vars = variantesPorProducto.get(p.id) || [];
            const tieneVars = Boolean(p.tiene_variantes || vars.length > 0);
            const stockVariantes = vars.reduce((acc, v) => acc + (Number(v.quantity) || 0), 0);
            const stockLoteOBase = lotesDelProducto.length > 0 ? stockRealGlobal : (Number(p.quantity) || 0);
            const stockFinal = tieneVars ? (stockVariantes + stockLoteOBase) : stockLoteOBase;

            return {
              id: p.id,
              name: p.name || 'SIN NOMBRE',
              price: Number(p.price) || 0,
              precioMayorista: p.precio_mayorista != null && !isNaN(Number(p.precio_mayorista)) ? Number(p.precio_mayorista) : undefined,
              // Usamos el costo del lote reciente, si no hay, usamos el del producto
              cost: loteMasReciente ? Number(loteMasReciente.cost_unit) : (Number(p.cost_price) || 0),
              quantity: stockFinal,
              stockBase: tieneVars ? stockLoteOBase : undefined,
              minStock: Number(p.min_stock) || 0,
              code: p.code || 'NO-SKU',
              barcode: p.barcode || '',
              category: p.category || 'GENERAL',
              categoriasExtra: Array.isArray(p.categorias_extra) ? p.categorias_extra : [],
              // Si el radar detectó consumo, fuerza la etiqueta, sino usa la que traiga de BD
              unit: esConsumo ? 'CONSUMO' : (p.unit || p.weight_unit || (p.control_type === 'WEIGHT' ? 'KG' : 'UND')),
              imageUrl: fotoDeCache(p.id) || p.image_path || null,
              preciosCantidad: escalasValidas(p.precios_cantidad), // fase 1.3
              presentaciones: presentacionesValidas(p.presentaciones), // fase 1.2
              vendido30: ventasData ? Number(ventas.get(String(p.id))?.vendido || 0) : undefined,
              ultimaVenta: ventas.get(String(p.id))?.ultima_venta || null,
              marca: p.marca || null,
              modelo: p.modelo || null,
              medida: p.medida || null,
              laboratorio: p.laboratorio || null,
              ubicacion: p.ubicacion || null,
              controlaSeries: Boolean(p.controla_series),
              mesesGarantia: Number(p.meses_garantia || 0),
              tipoIgv: p.tipo_igv || 'GRAVADO',
              esBolsa: Boolean(p.es_bolsa),
              tieneVariantes: tieneVars,
              variantes: vars,
              vencimiento: lotesDelProducto
                .filter((l: any) => Number(l.quantity) > 0 && diasParaVencer(l.expiration_date) !== null)
                .map((l: any) => String(l.expiration_date).slice(0, 10))
                .sort()[0] || null,
              tipoCompuesto: p.tipo_compuesto || 'ESTANDAR',
              costoAdicionalProduccion: Number(p.costo_adicional_produccion || 0),
            };
          });
          setCacheInventario({
            products: mapeados,
            dbCategories: catData ? catData.map((c: any) => c.name?.trim().toUpperCase()).filter(Boolean) : undefined,
          });
          setProducts(mapeados);
          // Descargar en segundo plano solo las fotos que falten en la PC
          void sincronizarFotosFaltantes(productsData);
        }
      } catch (error) {
        console.error("Error cargando inventario:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchInventory();
  }, [refreshProductsKey]);

  // Al llegar fotos nuevas en segundo plano, actualizamos la tabla visible
  useEffect(() => {
    const alActualizarFotos = () => {
      setProducts((prev) => prev.map((p) => {
        const foto = fotoDeCache(p.id);
        if (foto && foto !== p.imageUrl) {
          return { ...p, imageUrl: foto };
        }
        return p;
      }));
    };
    window.addEventListener('siumax-fotos-actualizadas', alActualizarFotos);
    return () => window.removeEventListener('siumax-fotos-actualizadas', alActualizarFotos);
  }, []);

  // Mantener la caché en memoria al día para que, al volver a Inventario, se vea el stock actual sin refrescar la página.
  useEffect(() => {
    if (products.length > 0) setCacheInventario({ products, dbCategories });
  }, [products, dbCategories]);

  const categoriasUnicas = useMemo(() => {
    const cats = products.map(p => p.category).filter(Boolean);
    // Mezcla categorías de productos y tabla, sin repetir por mayúsculas/minúsculas.
    const mapa = new Map<string, string>();
    [...cats, ...dbCategories].forEach((c) => {
      const limpio = String(c || '').trim();
      if (!limpio) return;
      const k = limpio.toUpperCase();
      if (!mapa.has(k)) mapa.set(k, limpio);
    });
    return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [products, dbCategories]);

  // LÓGICA MAESTRA DE FILTRADO Y ORDENAMIENTOñ
  const filteredProducts = useMemo(() => {
    let result = [...products];
    const camposBusqueda = (p: any) => [p.name, p.code, p.barcode, p.marca, p.modelo, p.medida, p.laboratorio, p.ubicacion];

    if (filtroCategoria) {
      const catSel = filtroCategoria.trim().toUpperCase();
      // 10/12/2026: también cuenta si la categoría está entre sus «otras categorías».
      result = result.filter(p => String(p.category || '').trim().toUpperCase() === catSel
        || (p.categoriasExtra || []).some((c: string) => String(c).trim().toUpperCase() === catSel));
    }

    if (filtroEstado === 'CON_STOCK') {
      result = result.filter(p => p.quantity > 0);
    } else if (filtroEstado === 'SIN_STOCK') {
      result = result.filter(p => p.quantity <= 0);
    } else if (filtroEstado === 'CRITICO') {
      result = result.filter(p => p.unit !== 'CONSUMO' && p.quantity <= p.minStock && p.quantity > 0);
    } else if (filtroEstado === 'VENCIDOS') {
      result = result.filter(p => estaVencido(p.vencimiento));
    } else if (filtroEstado === 'POR_VENCER') {
      result = result.filter(p => vencePronto(p.vencimiento));
    } else if (filtroEstado === 'SIN_VENTAS') {
      // Con stock y sin ninguna venta en 30 días (plata parada)
      result = result.filter(p => p.unit !== 'CONSUMO' && p.quantity > 0 && p.vendido30 === 0);
    }

    return buscarYOrdenar(result, searchQuery, camposBusqueda, (a, b) => {
      if (filtroOrden === 'RECIENTES') return (Number(b.id) || 0) - (Number(a.id) || 0);
      if (filtroOrden === 'NOMBRE_ASC') return a.name.localeCompare(b.name);
      if (filtroOrden === 'NOMBRE_DESC') return b.name.localeCompare(a.name);
      if (filtroOrden === 'STOCK_ASC') return a.quantity - b.quantity;
      if (filtroOrden === 'STOCK_DESC') return b.quantity - a.quantity;
      if (filtroOrden === 'PRECIO_ASC') return a.price - b.price;
      if (filtroOrden === 'PRECIO_DESC') return b.price - a.price;
      // Lo que cuesta lo que hay en el estante: primero donde hay más dinero inmovilizado
      if (filtroOrden === 'PLATA_PARADA') return (b.quantity * b.cost) - (a.quantity * a.cost);
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
  }, [products, searchQuery, filtroCategoria, filtroEstado, filtroOrden]);

  // Fase 2.4: para el filtro "Sin ventas (30 días)" de la pestaña Lotes
  const productosSinVentas = useMemo(() => new Set(products.filter((p) => p.vendido30 === 0).map((p) => String(p.id))), [products]);

  // === MATEMÁTICA DE LA PAGINACIÓN ===
  const totalPages = Math.ceil(filteredProducts.length / ITEMS_PER_PAGE);
  const paginatedProducts = filteredProducts.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setFiltroCategoria('');
    setFiltroEstado('');
    setFiltroOrden('NOMBRE_ASC');
  };

  // Botón del reloj (fila de Productos o de Lotes): ventana flotante con todos los lotes del producto,
  // también los agotados que la pestaña Lotes oculta. Al cerrarla, el selector vuelve al botón que la abrió.
  const [historialProducto, setHistorialProducto] = useState<ProductoHistorial | null>(null);
  const [historialRecarga, setHistorialRecarga] = useState(0); // tras editar un lote desde el historial, se vuelve a leer
  const [productoEtiqueta, setProductoEtiqueta] = useState<Product | null>(null); // fase 2.5: etiquetas
  const [focoAntesDelHistorial, setFocoAntesDelHistorial] = useState<HTMLElement | null>(null);
  const handleViewHistory = (item: any) => {
    const esLote = item.product_id != null;
    setFocoAntesDelHistorial(document.activeElement as HTMLElement | null);
    setHistorialProducto({
      id: String(esLote ? item.product_id : item.id),
      nombre: item.product_name || item.name || '',
      unidad: item.unit || undefined,
    });
  };
  const cerrarHistorial = () => {
    setHistorialProducto(null);
    const volver = focoAntesDelHistorial;
    setTimeout(() => { if (volver && document.body.contains(volver)) volver.focus(); }, 30);
  };

  const lowStockCount = products.filter(p => p.unit !== 'CONSUMO' && p.quantity <= p.minStock).length;
  const totalValue = products.reduce((acc, p) => acc + (p.cost * p.quantity), 0);

  // Auto-Focus Magnet para Inventario (Foco inicial en buscador)
  useEffect(() => {
    const isModalOpenActive = isModalOpen || isModalLoteOpen || isModalProveedoresOpen;
    const enforceFocus = () => {
      if (isModalOpenActive || document.querySelector('[role="dialog"]') || document.querySelector('.fixed.inset-0.z-50')) return;
      const active = document.activeElement;

      // 🛡️ NO SECUESTRAR FOCO SI EL SIDEBAR ESTÁ ABIERTO
      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') return;

      const activeTag = active?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'BUTTON' || activeTag === 'A' || activeTag === 'SELECT' || active?.getAttribute('role') === 'button') return;

      const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
      if (searchInput) {
        searchInput.focus();
        searchInput.select();
      }
    };

    const forceMountFocus = () => {
      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') return;

      // Solo si el selector no está en ningún lado: al cerrar una ventana ya volvió a la fila del producto, y llevarlo al
      // buscador hacía un "parpadeo" (la pantalla subía al buscador y otra regla lo regresaba a la fila; se notaba en
      // Evicamp, con la lista larga y con fotos — reporte del dueño 05/11/2026)
      const libre = !document.activeElement || document.activeElement === document.body;
      if (libre && !isModalOpenActive && !document.querySelector('.fixed.inset-0.z-50')) {
        const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
        }
      }
    };

    const handleGlobalClick = () => setTimeout(enforceFocus, 50);
    const handleWindowFocus = () => setTimeout(enforceFocus, 50);

    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('click', handleGlobalClick);

    const timer = setTimeout(forceMountFocus, 100);

    return () => {
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('click', handleGlobalClick);
      clearTimeout(timer);
    };
  }, [isModalOpen, isModalLoteOpen, isModalProveedoresOpen]);

  // Navegación de Grilla con Teclado (Patrón Selector de Evicamp)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Abortar si hay modal abierto
      if (isModalOpen || isModalLoteOpen || isModalProveedoresOpen || document.querySelector('.fixed.inset-0.z-50')) return;

      const active = document.activeElement as HTMLElement;
      if (active?.closest?.('#panel-compras')) return; // Compras maneja su propio teclado

      // 🛡️ PRIORIDAD DEL SIDEBAR: Si el sidebar está abierto o el foco está en el menú lateral, Inventario no interfiere
      const sidebar = document.getElementById('evicamp-sidebar');
      if (sidebar?.getAttribute('data-sidebar-open') === 'true') {
        return;
      }
      if (active && (active.id === 'evicamp-sidebar' || active.closest('#evicamp-sidebar') || sidebar?.contains(active))) {
        return;
      }

      // Ignorar si el foco o target es un campo de texto / input
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;

      const rowSelector = 'div[data-row="true"][role="button"]';
      const currentRow = active ? (active.closest(rowSelector) as HTMLElement) : null;
      // La paginación con id es la de Productos: en la vista Lotes está escondida y no se puede enfocar
      const visible = (el: HTMLElement | null) => (el && !el.closest('.hidden') && el.offsetParent !== null ? el : null);

      const getRows = () => {
        return Array.from(document.querySelectorAll(rowSelector))
          .filter((el): el is HTMLElement => {
            const htmlEl = el as HTMLElement;
            return !htmlEl.closest('.hidden');
          });
      };

      if (currentRow) {
        if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
          e.preventDefault();
          const rows = getRows();
          const rowIndex = rows.indexOf(currentRow);

          if (e.key === 'ArrowDown') {
            const nextRow = rows[rowIndex + 1];
            if (nextRow) {
              nextRow.focus();
              nextRow.scrollIntoView({ block: 'nearest' });
            } else {
              // Última fila: bajar a la paginación inferior o superior
              const btnNext = visible(document.getElementById('btn-pag-bottom-next-inventario')) || visible(document.getElementById('btn-pag-bottom-next-lotes'))
                || visible(document.getElementById('btn-pag-next-inventario')) || visible(document.getElementById('btn-pag-next-lotes'));
              const btnPrev = visible(document.getElementById('btn-pag-bottom-prev-inventario')) || visible(document.getElementById('btn-pag-bottom-prev-lotes'))
                || visible(document.getElementById('btn-pag-prev-inventario')) || visible(document.getElementById('btn-pag-prev-lotes'));
              if (btnNext && btnNext.getAttribute('aria-disabled') !== 'true') {
                btnNext.focus();
              } else if (btnPrev && btnPrev.getAttribute('aria-disabled') !== 'true') {
                btnPrev.focus();
              } else {
                (btnNext || btnPrev)?.focus();
              }
            }
          } else if (e.key === 'ArrowUp') {
            // Si hay una fila previa, subir a ella
            if (rowIndex > 0) {
              const prevRow = rows[rowIndex - 1];
              if (prevRow) {
                prevRow.focus();
                prevRow.scrollIntoView({ block: 'nearest' });
              }
            } else {
              // Fila 0 (primera fila): SUBIR A LA PAGINACIÓN SUPERIOR
              const btnPrev = visible(document.getElementById('btn-pag-prev-inventario')) || visible(document.getElementById('btn-pag-prev-lotes'));
              const btnNext = visible(document.getElementById('btn-pag-next-inventario')) || visible(document.getElementById('btn-pag-next-lotes'));
              if (btnPrev && btnPrev.getAttribute('aria-disabled') !== 'true') {
                btnPrev.focus();
              } else if (btnNext) {
                btnNext.focus();
              } else if (btnPrev) {
                btnPrev.focus();
              } else {
                const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
                if (searchInput) {
                  searchInput.focus();
                  searchInput.select();
                  searchInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
              }
            }
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            // Navegación horizontal DENTRO de la fila (hacia botones de acción)
            const focusables = [currentRow, ...Array.from(currentRow.querySelectorAll('button:not([disabled])'))] as HTMLElement[];
            const focusIndex = focusables.indexOf(active);

            if (e.key === 'ArrowRight') {
              const nextTarget = focusables[focusIndex + 1];
              if (nextTarget) nextTarget.focus();
            } else if (e.key === 'ArrowLeft') {
              const prevTarget = focusables[focusIndex - 1];
              if (prevTarget) prevTarget.focus();
            }
          }
        } else if (e.key === 'Escape') {
          // Escape en la fila sube al buscador y lo selecciona
          const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
          if (searchInput) {
            e.preventDefault();
            searchInput.focus();
            searchInput.select();
          }
        }
      } else {
        // 🛡️ RESCATE DE FOCO PERDIDO: Si el foco quedó en document.body o fuera de la grilla.
        // Si el control ya atendió la flecha (pestañas, botones, buscador…), no se pisa lo que hizo.
        if (e.defaultPrevented) return;
        if (e.key === 'ArrowUp') {
          // 🛡️ TOPE: Si el foco está en un botón o control superior, actuar como límite y no devolver el foco abajo.
          // Pero si es un botón de paginación inferior, subir a la última fila visible.
          if (active && (active.tagName === 'BUTTON' || active.closest('button'))) {
            const esPaginacionInferior = !!active.id?.includes('bottom');
            if (esPaginacionInferior) {
              e.preventDefault();
              e.stopPropagation();
              const rows = getRows();
              if (rows.length > 0) {
                const target = rows[rows.length - 1];
                target.focus();
                target.scrollIntoView({ block: 'nearest' });
              } else {
                const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
                searchInput?.focus();
              }
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          e.preventDefault();
          const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
            searchInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          const rows = getRows();
          if (rows.length > 0) {
            rows[0].focus();
            rows[0].scrollIntoView({ block: 'nearest' });
          } else {
            const searchInput = document.getElementById('buscador-global-inventario') as HTMLInputElement | null;
            if (searchInput) searchInput.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isModalOpen, isModalLoteOpen, isModalProveedoresOpen, vistaActiva, refreshLotesKey]);

  return (
    <div className="flex flex-col gap-6 pb-10 text-[var(--color-ink)] font-mono h-full bg-[var(--color-bg)] relative">
      {loading && products.length === 0 && (
        <div className="absolute inset-0 bg-white/80 dark:bg-[var(--color-surface)]/80 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="w-8 h-8 border-4 border-[var(--color-border)] border-t-[var(--color-ink)] animate-spin rounded-full"></div>
            <span className="text-[12px] font-black text-[var(--color-ink)] uppercase tracking-widest font-mono">Cargando...</span>
          </div>
        </div>
      )}
{/* ENCABEZADO UNIFICADO NEOBRUTALISTA */}
        <div className="bg-[var(--color-bg)] border-b-2 border-[var(--color-ink)] px-3 sm:px-4 lg:px-4 2xl:px-6 py-4 sm:py-6 flex flex-wrap justify-between items-center gap-4 shrink-0">
          
          {/* LADO IZQUIERDO: TITULO Y SWITCH */}
          <div className="flex flex-col md:flex-row items-start md:items-center gap-4 2xl:gap-6 min-w-0 max-w-full">
            {/* Título */}
            {/* En celular/tablet el nombre ya está en la barra de arriba (junto a MENÚ): no repetirlo */}
            <div className="hidden lg:flex items-center gap-3 shrink-0">
              <div className="w-10 h-10 bg-[var(--color-accent-bg)] border-2 border-[var(--color-accent)] flex items-center justify-center rounded-none shrink-0">
                <Package size={20} className="text-[var(--color-accent)]" />
              </div>
              <div>
                <h1 className="text-xl lg:text-2xl font-black text-[var(--color-ink)] uppercase tracking-widest whitespace-nowrap">
                  Inventario
                </h1>
              </div>
            </div>

            {/* Switch de Vista */}
            <div className="pestanas-sobrias flex border-2 border-[var(--color-ink)] bg-[var(--color-bg)] min-w-0 w-full md:w-auto">
              {!soloCompras && (
              <button 
                id="btn-tab-productos"
                data-activa={vistaActiva === 'PRODUCTOS'}
                onClick={() => setVistaActiva('PRODUCTOS')} 
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-tab-lotes')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (bajarACompras(e.currentTarget)) return;
                    const destino = document.getElementById('buscador-global-inventario');
                    (filaEnMedio(e.currentTarget, destino, BOTONES_INVENTARIO) || destino)?.focus();
                  }
                }}
                className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-3 2xl:px-4 py-2.5 lg:py-3 whitespace-nowrap text-[10px] sm:text-xs font-black uppercase tracking-widest transition-all rounded-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] ${vistaActiva === 'PRODUCTOS' ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-bg)]'}`}
              >
                <Package size={14} /> Productos
              </button>
              )}
              {!soloCompras && (
              <button 
                id="btn-tab-lotes"
                data-activa={vistaActiva === 'LOTES'}
                onClick={() => setVistaActiva('LOTES')} 
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-tab-productos')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-tab-compras')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (bajarACompras(e.currentTarget)) return;
                    const destino = document.getElementById('buscador-global-inventario');
                    (filaEnMedio(e.currentTarget, destino, BOTONES_INVENTARIO) || destino)?.focus();
                  }
                }}
                className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-3 2xl:px-4 py-2.5 lg:py-3 whitespace-nowrap text-[10px] sm:text-xs font-black uppercase tracking-widest transition-all rounded-none cursor-pointer border-l-2 border-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] ${vistaActiva === 'LOTES' ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-bg)]'}`}
              >
                <Layers size={14} /> Lotes
              </button>
              )}
              {/* Listas de compras a proveedores; al recibir el pedido se crean los lotes (components/PanelCompras.tsx) */}
              <button
                id="btn-tab-compras"
                data-activa={vistaActiva === 'COMPRAS'}
                onClick={() => setVistaActiva('COMPRAS')}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-tab-lotes')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    (document.getElementById('btn-tab-activos') || document.getElementById('btn-nuevo-producto'))?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    { const destino = inicioCompras() || document.getElementById('buscador-global-inventario'); (filaEnMedio(e.currentTarget, destino, BOTONES_INVENTARIO) || destino)?.focus(); } // ↓ al buscador de Compras
                  }
                }}
                className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-3 2xl:px-4 py-2.5 lg:py-3 whitespace-nowrap text-[10px] sm:text-xs font-black uppercase tracking-widest transition-all rounded-none cursor-pointer border-l-2 border-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] ${vistaActiva === 'COMPRAS' ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-bg)]'}`}
              >
                <ShoppingCart size={14} /> Compras
              </button>
              {/* Talleres y servicios (SiuMax Nego, paso 3d): herramientas que se prestan, vehículos con SOAT y mantenimientos */}
              {verHerramientas && !soloCompras && (
              <button
                id="btn-tab-activos"
                data-activa={vistaActiva === 'ACTIVOS'}
                onClick={() => setVistaActiva('ACTIVOS')}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-tab-compras')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    (document.getElementById('btn-nuevo-producto') || document.getElementById('btn-subtab-herramientas'))?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    (vistaActiva === 'ACTIVOS' ? document.getElementById('buscador-activos') : document.getElementById('buscador-global-inventario'))?.focus();
                  }
                }}
                className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-3 2xl:px-4 py-2.5 lg:py-3 whitespace-nowrap text-[10px] sm:text-xs font-black uppercase tracking-widest transition-all rounded-none cursor-pointer border-l-2 border-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] whitespace-nowrap ${vistaActiva === 'ACTIVOS' ? 'bg-[var(--color-ink)] text-[var(--color-accent)]' : 'text-[var(--color-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-bg)]'}`}
              >
                {/* 10/12/2026 (dueño): nombre más general para herramientas, vehículos y equipos. */}
                <Wrench size={14} /> <span>Activos</span>
              </button>
              )}
            </div>
          </div>

          {!soloCompras && vistaActiva !== 'ACTIVOS' && (<>
          {/* LADO DERECHO: METRICAS Y BOTONES DE ACCIÓN (en Herramientas y vehículos van los suyos, abajo) */}
          {/* Una sola fila con el título y las pestañas si entra; si no entra, los botones bajan solos (06/11/2026) */}
          <div className="flex items-center gap-4 max-w-full min-w-0 pb-1 pr-1">
            

            {/* Botones de Acción */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap 2xl:flex-nowrap sm:gap-2 2xl:gap-3 gap-2 min-w-0">
              <button
                id="btn-nuevo-producto"
                onClick={() => (puedeEditarProductos ? setIsModalOpen(true) : avisarSinPermiso('crear productos'))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-tab-lotes')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-ingresar-lote')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!bajarACompras(e.currentTarget)) document.getElementById('filtro-categoria-inventario')?.focus();
                  }
                }}
                style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties}
                className="boton-cabecera bg-[var(--color-accent)] text-[var(--color-ink)] px-1 sm:px-3 2xl:px-4 py-3 min-w-0 whitespace-nowrap border-2 border-[var(--color-ink)] font-black text-[10px] lg:text-xs uppercase tracking-normal sm:tracking-wider flex items-center justify-center gap-1 sm:gap-2 hover:bg-[var(--color-ink)] hover:text-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-ink)] transition-all cursor-pointer rounded-none"
              >
                <Plus size={16} /> <span className="hidden sm:inline">Nuevo</span> Producto
              </button>
              <button
                id="btn-ingresar-lote"
                onClick={() => (puedeIngresarLotes ? setIsModalLoteOpen(true) : avisarSinPermiso('ingresar lotes'))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-nuevo-producto')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-header-producir')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!bajarACompras(e.currentTarget)) document.getElementById('filtro-estado-inventario')?.focus();
                  }
                }}
                style={{ '--icono': 'var(--color-ink)' } as React.CSSProperties}
                className="boton-cabecera bg-[var(--color-ink)] text-[var(--color-accent)] px-1 sm:px-3 2xl:px-4 py-3 min-w-0 whitespace-nowrap border-2 border-[var(--color-ink)] font-black text-[10px] lg:text-xs uppercase tracking-normal sm:tracking-wider flex items-center justify-center gap-1 sm:gap-2 hover:bg-[var(--color-bg)] hover:text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] transition-all cursor-pointer rounded-none"
              >
                <Database size={16} /> <span className="hidden sm:inline">Ingresar</span> Lote
              </button>
              <button
                id="btn-header-producir"
                onClick={() => {
                  setProductoParaProduccion(null);
                  setIsModalProduccionOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-ingresar-lote')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-traspasos')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!bajarACompras(e.currentTarget)) document.getElementById('filtro-orden-inventario')?.focus();
                  }
                }}
                style={{ '--icono': '#059669' } as React.CSSProperties}
                className="boton-cabecera bg-emerald-600 text-white px-1 sm:px-3 2xl:px-4 py-3 min-w-0 whitespace-nowrap border-2 border-[var(--color-ink)] font-black text-[10px] lg:text-xs uppercase tracking-normal sm:tracking-wider flex items-center justify-center gap-1 sm:gap-2 hover:bg-emerald-700 hover:text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 transition-all cursor-pointer rounded-none"
              >
                <Layers size={16} /> <span className="hidden sm:inline">Armar producto</span>
              </button>
              <button
                id="btn-traspasos"
                onClick={() => (puedeIngresarLotes ? setIsModalTraspasoOpen(true) : avisarSinPermiso('gestionar traspasos'))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-header-producir')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    document.getElementById('btn-proveedores')?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!bajarACompras(e.currentTarget)) document.getElementById('filtro-orden-inventario')?.focus();
                  }
                }}
                style={{ '--icono': '#4F46E5' } as React.CSSProperties}
                className="boton-cabecera bg-indigo-600 text-white px-1 sm:px-3 2xl:px-4 py-3 min-w-0 whitespace-nowrap border-2 border-[var(--color-ink)] font-black text-[10px] lg:text-xs uppercase tracking-normal sm:tracking-wider flex items-center justify-center gap-1 sm:gap-2 hover:bg-indigo-700 hover:text-white focus:outline-none focus:ring-2 focus:ring-indigo-400 transition-all cursor-pointer rounded-none"
              >
                <ArrowRightLeft size={16} /> <span className="hidden sm:inline">Traspasos</span>
              </button>
              <button
                id="btn-proveedores"
                onClick={() => (puedeProveedores ? setIsModalProveedoresOpen(true) : avisarSinPermiso('gestionar proveedores'))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById('btn-traspasos')?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (!bajarACompras(e.currentTarget)) document.getElementById('filtro-orden-inventario')?.focus();
                  }
                }}
                style={{ '--icono': 'var(--color-info)' } as React.CSSProperties}
                className="boton-cabecera bg-[var(--color-bg)] text-[var(--color-info)] px-1 sm:px-3 2xl:px-4 py-3 min-w-0 whitespace-nowrap border-2 border-[var(--color-info)] font-black text-[10px] lg:text-xs uppercase tracking-normal sm:tracking-wider flex items-center justify-center gap-1 sm:gap-2 hover:bg-[var(--color-info)] hover:text-white focus:outline-none focus:ring-2 focus:ring-[var(--color-info)] transition-all cursor-pointer rounded-none"
              >
                <Users size={16} className="shrink-0" /> <span className="truncate">Proveedores</span>
              </button>
            </div>
          </div>
          </>)}
        </div>

      {!enLinea && (
        <div role="status" className="mx-2 sm:mx-3 px-3 py-2 border-2 border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-[var(--color-warning-dark)] font-mono text-xs font-bold">
          🔌 SIN INTERNET: puedes seguir trabajando en Inventario (productos, lotes, mermas, pedidos de Compras); todo se sube solo al volver la conexión. Solo el buscador de fotos y el autocompletar por código de barras necesitan internet.
        </div>
      )}

      {vistaActiva !== 'COMPRAS' && vistaActiva !== 'ACTIVOS' && <FiltrosInventario
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        matchCount={filteredProducts.length}
        categorias={categoriasUnicas}
        filtroCategoria={filtroCategoria}
        setFiltroCategoria={setFiltroCategoria}
        filtroEstado={filtroEstado}
        setFiltroEstado={setFiltroEstado}
        filtroOrden={filtroOrden}
        setFiltroOrden={setFiltroOrden}
        onClearFilters={handleClearFilters}
      />}

      <div className="flex flex-col relative pb-3 sm:pb-6 lg:pb-8">
        <div className={`${vistaActiva === 'PRODUCTOS' ? 'flex flex-col' : 'hidden'}`}>
          {/* PASAMOS LOS DATOS PAGINADOS A LA TABLA */}
          <TablaProductos 
  loading={loading} 
  productos={paginatedProducts} 
  currentPage={currentPage}
  totalPages={totalPages}
  onPageChange={setCurrentPage}
  onEditProduct={(p) => {
    if (!puedeEditarProductos) { avisarSinPermiso('editar productos'); return; }
    setProductToEdit(p);
    setIsModalOpen(true);
  }}
  onDeleteProduct={async (productToDelete) => {
    if (!puedeEliminarProductos) { avisarSinPermiso('eliminar productos'); return; }
    // 1. EJECUCIÓN DEL PROCEDIMIENTO ALMACENADO EN POSTGRESQL (RPC)
    // Conectamos con el nombre exacto de tu función SQL y blindamos el ID
    const { error } = await supabase.rpc('fn_soft_delete_product', {
      p_product_id: String(productToDelete.id),
      p_user_name: 'Admin'
    });

    if (error) {
      console.error("Error técnico de BD (Evicamp):", error);
      alert("⚠️ Fallo crítico: No se pudo retirar el producto.");
      return;
    }

    // 2. ACTUALIZACIÓN VISUAL INMEDIATA (Latencia 0ms)
    setProducts(prevProducts => prevProducts.filter(p => p.id !== productToDelete.id));
    
    // 3. 🛡️ EVICAMP: Recarga táctica de TablaLotes para eliminar los lotes del producto
    setRefreshLotesKey(prev => prev + 1);
  }}
  // === NUEVA CONEXIÓN AQUÍ ===
  onViewHistory={(producto) => {
    handleViewHistory(producto);
  }}
  // Fase 2.5: ícono de etiqueta en las acciones de cada producto
  onEtiqueta={(producto) => setProductoEtiqueta(producto)}
  // Fase 8: Producción rápida desde la fila de un producto con receta
  onProducir={(producto) => {
    setProductoParaProduccion(producto);
    setIsModalProduccionOpen(true);
  }}
  // ===========================
/>
        </div>
        {vistaActiva === 'ACTIVOS' && <Activos />}
        {vistaActiva === 'COMPRAS' && (
          <PanelCompras
            productos={products}
            onStockActualizado={(cambios) => {
              const nuevo = new Map(cambios.map((c) => [String(c.id), c.quantity]));
              setProducts((prev) => prev.map((p) => (nuevo.has(String(p.id)) ? { ...p, quantity: nuevo.get(String(p.id))! } : p)));
              setRefreshLotesKey((k) => k + 1); // la pestaña Lotes muestra los lotes nuevos
            }}
          />
        )}
        <div className={`${vistaActiva === 'LOTES' ? 'flex flex-col' : 'hidden'}`}>
          <TablaLotes 
            key={refreshLotesKey} // 🛡️ EVICAMP: Al cambiar esta variable, React destruye y vuelve a crear la tabla fresca
            searchQuery={searchQuery}
            filtroCategoria={filtroCategoria}
            filtroEstado={filtroEstado}
            filtroOrden={filtroOrden}
            sinVentas={productosSinVentas}
            nuevoLoteInyectado={nuevoLoteRealtime}
            onViewHistory={(lote) => {
              handleViewHistory(lote);
            }}
            onEditLote={(lote) => {
              if (!puedeIngresarLotes) { avisarSinPermiso('editar lotes'); return; }
              setLoteToEdit(lote);
              setIsModalLoteOpen(true);
            }}
            // [ RETORNO TÉCNICO ]: Si se borra un lote, actualizamos la memoria de productos
            onLoteDeleted={(productId, quantityRemoved) => {
              setProducts(prev => prev.map(p => {
                if (String(p.id) !== String(productId)) return p;
                const nuevoStock = Math.max(0, p.quantity - quantityRemoved);
                return {
                  ...p,
                  quantity: nuevoStock,
                  // Si el stock llega a 0, reseteamos el costo visual para que no confunda
                  cost: nuevoStock === 0 ? 0 : p.cost 
                };
              }));
            }}
          />
        </div>
      </div>

      <ModalProducto 
        isOpen={isModalOpen} 
        initialData={productToEdit}
        productosExistentes={products}
        // Combos y recetas se arman en Producir (05/11/2026): desde Editar producto se abre esa ventana
        onAbrirProduccion={(p) => {
          setIsModalOpen(false);
          setTimeout(() => setProductToEdit(null), 200);
          setProductoParaProduccion(products.find((x) => String(x.id) === String(p.id)) || p);
          setProduccionParaCambiar(true);
          setIsModalProduccionOpen(true);
        }}
        onClose={() => {
      setIsModalOpen(false);
      setTimeout(() => setProductToEdit(null), 200);
    }}
        onGoToLotes={(productoRecienCreado) => {
          setIsModalOpen(false);
          setProductToEdit(null);
          setVistaActiva('LOTES');
          
          // Si nos llega un producto, lo metemos en memoria y abrimos el modal de Lotes
          if (productoRecienCreado) {
            setPreselectedLoteProduct(productoRecienCreado);
            setIsModalLoteOpen(true);
          }
        }}
        onProductSaved={(nuevoProducto: any) => {
          // [ RETORNO TÉCNICO ]: Mapeo de integridad. Si es edición, preservamos el stock calculado actual.
          const stockActual = products.find(p => p.id === nuevoProducto.id)?.quantity;

          const tieneVars = Boolean(nuevoProducto.tiene_variantes ?? nuevoProducto.tieneVariantes);
          const varsLista = nuevoProducto.variantes || [];
          const stockVars = varsLista.reduce((acc: number, v: any) => acc + (Number(v.quantity) || 0), 0);

          const productoFormateado: Product = {
            ...nuevoProducto,
            id: nuevoProducto.id,
            name: nuevoProducto.name,
            cost: Number(nuevoProducto.cost_price || nuevoProducto.cost || 0),
            price: Number(nuevoProducto.price || 0),
            quantity: tieneVars ? stockVars : (stockActual !== undefined ? stockActual : Number(nuevoProducto.quantity || 0)),
            minStock: Number(nuevoProducto.min_stock || nuevoProducto.minStock || 0),
            category: nuevoProducto.category,
            // 10/12/2026: sin esto el filtro por una categoría EXTRA no lo encontraba hasta recargar.
            categoriasExtra: Array.isArray(nuevoProducto.categorias_extra) ? nuevoProducto.categorias_extra : (nuevoProducto.categoriasExtra || []),
            code: nuevoProducto.code,
            unit: nuevoProducto.unit,
            preciosCantidad: escalasValidas(nuevoProducto.precios_cantidad), // fase 1.3
            presentaciones: presentacionesValidas(nuevoProducto.presentaciones), // fase 1.2
            imageUrl: nuevoProducto.image_url || nuevoProducto.image_path || null,
            marca: nuevoProducto.marca || null,
            modelo: nuevoProducto.modelo || null,
            medida: nuevoProducto.medida || null,
            laboratorio: nuevoProducto.laboratorio || null,
            ubicacion: nuevoProducto.ubicacion || null,
            controlaSeries: Boolean(nuevoProducto.controla_series ?? nuevoProducto.controlaSeries),
            mesesGarantia: Number(nuevoProducto.meses_garantia ?? nuevoProducto.mesesGarantia ?? 0),
            tipoIgv: nuevoProducto.tipo_igv ?? nuevoProducto.tipoIgv ?? 'GRAVADO',
            esBolsa: Boolean(nuevoProducto.es_bolsa ?? nuevoProducto.esBolsa),
            tieneVariantes: tieneVars,
            variantes: varsLista,
            tipoCompuesto: nuevoProducto.tipo_compuesto ?? nuevoProducto.tipoCompuesto ?? 'ESTANDAR',
            costoAdicionalProduccion: Number(nuevoProducto.costo_adicional_produccion ?? nuevoProducto.costoAdicionalProduccion ?? 0),
          };

          if (productToEdit) {
            setProducts(prev => prev.map(p => p.id === productToEdit.id ? productoFormateado : p));
            // 🛡️ EVICAMP: Si editamos el producto, forzamos recarga de Lotes para que muestre el nuevo nombre/datos
            setRefreshLotesKey(prev => prev + 1);
          } else {
            setProducts(prev => [productoFormateado, ...prev]);
            setFiltroOrden('RECIENTES');
            setSearchQuery('');
            setFiltroCategoria('');
            setFiltroEstado('');
            setCurrentPage(1);
          }
        }}
      />
      <ModalGestionProveedores isOpen={isModalProveedoresOpen} onClose={() => setIsModalProveedoresOpen(false)} />
      <ModalHistorialLotes
        producto={historialProducto}
        onClose={cerrarHistorial}
        recarga={historialRecarga}
        // Editar un lote desde el historial: la misma ventana que en la pestaña Lotes (se abre encima)
        onEditarLote={(lote) => { setLoteToEdit(lote); setIsModalLoteOpen(true); }}
        // Eliminado desde el historial: baja el stock en pantalla y la pestaña Lotes se vuelve a leer
        onRetirado={(productId, cantidad) => {
          setProducts((prev) => prev.map((p) => {
            if (String(p.id) !== String(productId)) return p;
            const nuevoStock = Math.max(0, p.quantity - cantidad);
            return { ...p, quantity: nuevoStock, cost: nuevoStock === 0 ? 0 : p.cost };
          }));
          setRefreshLotesKey((k) => k + 1);
        }}
      />
      <ModalEtiqueta key={productoEtiqueta?.id ?? 'ninguno'} producto={productoEtiqueta} onClose={() => setProductoEtiqueta(null)} />
      {/* INVOCACIÓN DEL NUEVO MODAL DE LOTES */}
      <ModalLote 
        isOpen={isModalLoteOpen} 
        onClose={() => {
          setIsModalLoteOpen(false);
          setPreselectedLoteProduct(null);
          setLoteToEdit(null); // <-- LIMPIAR MEMORIA
          // Se editó desde el historial: lo actualiza (el selector vuelve al lote) y la pestaña Lotes se vuelve a leer
          if (historialProducto) { setHistorialRecarga((n) => n + 1); setRefreshLotesKey((k) => k + 1); }
        }} 
        productos={products} 
        initialProduct={preselectedLoteProduct}
        initialLote={loteToEdit} // <-- PASAMOS EL LOTE A EDITAR
        onLoteSaved={(lote) => {
          setNuevoLoteRealtime(lote);
          setLoteToEdit(null);
          setFiltroOrden('RECIENTES');
          setRefreshLotesKey(prev => prev + 1);
          if (!loteToEdit) setSearchQuery(''); 

          // 🛡️ PARCHE EVICAMP: Actualizamos la pantalla al instante tanto para LOTES NUEVOS como para EDICIONES
          const cantidadDiferencia = loteToEdit 
            ? Number(lote.quantity) - Number(loteToEdit.quantity || 0) 
            : Number(lote.initial_quantity || lote.quantity);

          setProducts(prevProducts => prevProducts.map(p => 
            String(p.id) === String(lote.product_id)
              ? { 
                  ...p, 
                  quantity: Math.max(0, p.quantity + cantidadDiferencia),
                  cost: Number(lote.cost_unit) // <-- ACTUALIZA EL COSTO UNITARIO CON EL DEL NUEVO LOTE
                } 
              : p
          ));
        }}
      />
      {/* MODAL DE PRODUCCIÓN Y RECETAS (FASE 8) */}
      <ModalProduccion
        isOpen={isModalProduccionOpen}
        onClose={() => {
          setIsModalProduccionOpen(false);
          setProductoParaProduccion(null);
          setProduccionParaCambiar(false);
        }}
        paraCambiar={produccionParaCambiar}
        // Tallas y colores › "Guardar e ir a Lotes" (o "Ingresar lote" de la lista): pestaña Lotes + Ingresar lote con ese producto
        onIngresarLote={(p) => { setVistaActiva('LOTES'); setPreselectedLoteProduct(p); setIsModalLoteOpen(true); }}
        productos={products}
        productoInicial={productoParaProduccion}
        onSuccess={() => {
          setRefreshProductsKey((prev) => prev + 1);
          setRefreshLotesKey((prev) => prev + 1);
        }}
        // "Ir a Lotes": pestaña Lotes buscando ese producto
        onIrALotes={(nombre) => { setVistaActiva('LOTES'); setSearchQuery(nombre); }}
      />
      {/* MODAL DE TRASPASOS (FASE 9) */}
      {isModalTraspasoOpen && (
        <ModalTraspaso
          onClose={() => setIsModalTraspasoOpen(false)}
          onTraspasoExitoso={() => {
            setRefreshProductsKey((k) => k + 1);
            setRefreshLotesKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
};