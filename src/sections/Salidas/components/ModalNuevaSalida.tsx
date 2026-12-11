import React, { useState, useEffect, useMemo, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Truck, X, Plus, Trash2, Search, Check, RotateCcw, Zap, Package, User, Wrench, Target, MapPin, Calendar, UserCheck, Users, FileText } from 'lucide-react';
import { supabase } from '../../../db/supabase';
import { fotoDeCache, sincronizarFotosFaltantes } from '../../../utils/cacheFotos';
import { traerTodo } from '../../../utils/traerTodo';
import { useCerrarConEscape } from '../../../utils/useCerrarConEscape';
import { avisar, confirmar } from '../../../utils/dialogos';
import { useEmpleado } from '../../../utils/permisos';
import { BotonEscanerCelular } from '../../../components/BotonEscanerCelular';
import { buscarProductoPorCodigo } from '../../../utils/decodificarBarras';
import { buscarYOrdenar, coincideBusqueda } from '../../../utils/busqueda';
import { presentacionesValidas, type Presentacion } from '../../../utils/presentaciones';
import { VistaPreviaSalida } from './VistaPreviaSalida';
import { BloqueHerramientasSalida, registrarHerramientasSalida, type HerramientaElegida } from './HerramientasSalida';
import { UnidadMaterial } from './UnidadMaterial';
import { useEmpresaComprobante } from '../empresa';
import { ID_CLIENTE_NOTA, esSalidaNota, nombreClienteSalida } from '../clienteNota';
import { direccionLegible } from '../../../utils/direccion';
import type { TipoSalida, Salida } from '../types';

interface ModalNuevaSalidaProps {
  isOpen: boolean;
  salidaRaiz?: Salida | null;
  datosIniciales?: {
    tipo?: TipoSalida;
    customerId?: number | '';
    bienId?: number | '' | 'otro';
    clienteLibre?: string;
    bienLibre?: string;
    direccion?: string;
    ubicacion?: string;
    trabajadoresIds?: number[];
    observaciones?: string;
  } | null;
  onClose: () => void;
  onSuccess: (salidaCreada: any) => void;
}

// Foto referencial del producto, como en la Caja (14/11/2026, dueño: "que se parezca al de la caja en ver una imagen
// referencial o ver bien las letras"). Las fotos vienen de la memoria de fotos (cacheFotos), nunca de la lista.
const fotoProducto = (id: number | null | undefined, imagePath?: string | null): string => {
  const img = (id != null ? fotoDeCache(id) : null) || imagePath || '';
  return img.startsWith('http') || img.startsWith('data:') ? img : '';
};

const FotoMiniatura: React.FC<{ src: string; tamano: string; nombre: string }> = ({ src, tamano, nombre }) => (
  <div className={`${tamano} shrink-0 flex items-center justify-center border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden`}>
    {src ? (
      <img src={src} alt={nombre} loading="lazy" className="max-w-full max-h-full object-contain"
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
    ) : (
      <Package size={18} className="text-[var(--color-muted)]" />
    )}
  </div>
);

// Caché en memoria para carga en 0 ms
let _cacheCatalogosServic: {
  clientes?: any[];
  trabajadores?: any[];
  productos?: any[];
  empleados?: any[];
  timestamp?: number;
} = {};

const CLAVE_BORRADOR_SALIDA = 'siumax_servic_borrador_salida';

// 10/12/2026 (dueño): «que resalten los títulos para saber lo que hace cada cosa; la primera vez marea».
// Cada campo lleva un ícono en un cuadro de color, el título grande y debajo una ayuda corta de para qué sirve.
const TituloCampo: React.FC<{ htmlFor?: string; icono: React.ElementType; titulo: string; ayuda?: string; obligatorio?: boolean }> = ({
  htmlFor, icono: Icono, titulo, ayuda, obligatorio,
}) => (
  // Punto medio (dueño: «exageraste con lo vistoso»): ícono pequeño sin cuadro, título algo más grande
  // y la ayuda en la misma línea, en gris.
  <label htmlFor={htmlFor} className="flex items-center gap-1.5 mb-1 cursor-pointer select-none min-w-0 leading-tight">
    <Icono size={13} strokeWidth={2.25} className="shrink-0 text-[var(--color-muted)]" aria-hidden="true" />
    <span className="shrink-0 text-[12px] sm:text-[13px] font-black uppercase text-[var(--color-ink)]">
      {titulo}{obligatorio && <span className="text-[var(--color-danger,#dc2626)] ml-0.5" title="Obligatorio">*</span>}
    </span>
    {ayuda && <span className="min-w-0 truncate text-[10.5px] font-semibold normal-case text-[var(--color-muted)]">· {ayuda}</span>}
  </label>
);

// Al editar una salida, las etiquetas CLIENTE:/ATIENDE: se vuelven a armar desde los campos
// (clienteLibre/bienLibre). Se quitan de la nota guardada para no duplicarlas.
const sinEtiquetasNota = (texto?: string | null): string =>
  String(texto || '')
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s && !/^(CLIENTE|ATIENDE)\s*:/i.test(s))
    .join(' | ');

// Lee el valor de una nota guardada como "CLIENTE: nombre" o "ATIENDE: nombre".
// Se usa al editar para devolver ese nombre a su cuadro y que no se pierda.
const valorEtiquetaNota = (texto: string | null | undefined, etiqueta: 'CLIENTE' | 'ATIENDE'): string => {
  let valor = '';
  for (const parte of String(texto || '').split('|')) {
    const m = parte.trim().match(new RegExp(`^${etiqueta}\\s*:\\s*(.+)$`, 'i'));
    if (m) valor = m[1].trim();
  }
  return valor;
};

export const ModalNuevaSalida: React.FC<ModalNuevaSalidaProps> = ({
  isOpen,
  salidaRaiz,
  datosIniciales,
  onClose,
  onSuccess,
}) => {
  // La salida recién guardada se muestra en la vista previa; la empresa da logo y nombre al comprobante.
  const [salidaParaPrevia, setSalidaParaPrevia] = useState<Salida | null>(null);
  const empresa = useEmpresaComprobante();

  // 194: con la vista previa abierta, Escape la cierra a ella (no el formulario de atrás).
  useCerrarConEscape(isOpen && !salidaParaPrevia, onClose);

  // Form State
  const [tipo, setTipo] = useState<TipoSalida>('SERVICIO');
  const [customerId, setCustomerId] = useState<number | ''>('');
  // Buscador desplegable de cliente (fase 187): escribes nombre, DNI o RUC y eliges de la lista. La misma lista
  // ofrece registrar el nombre escrito COMO NOTA; no hay botón ni campo aparte. clienteLibre guarda esa nota.
  const [busquedaCliente, setBusquedaCliente] = useState('');
  const [clienteListaAbierta, setClienteListaAbierta] = useState(false);
  const [indiceCliente, setIndiceCliente] = useState(0);
  // Nombres libres (pedido del dueño 18/11): si el cliente o lo que se atiende no está en la lista, se escribe aquí y
  // se guarda dentro de observaciones como nota (la salida necesita un cliente y un bien de la base por FK).
  const [clienteLibre, setClienteLibre] = useState('');
  const [bienId, setBienId] = useState<number | '' | 'otro'>('');
  const [bienLibre, setBienLibre] = useState('');
  const [direccion, setDireccion] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [observaciones, setObservaciones] = useState('');
  const [trabajadoresSeleccionados, setTrabajadoresSeleccionados] = useState<number[]>([]);
  // 10/12/2026: herramientas que se lleva el personal (se registran al guardar la salida).
  const [herramientasSalida, setHerramientasSalida] = useState<HerramientaElegida[]>([]);

  // 204 (dueño 23/11/2026): todos los usuarios activos, el que entró viene por defecto, obligatorio,
  // con el nombre en el comprobante y cambiable después en el detalle de la salida.
  const yo = useEmpleado();
  const [empleadoId, setEmpleadoId] = useState<string>('');
  const [empleados, setEmpleados] = useState<any[]>(_cacheCatalogosServic.empleados || []);
  const empleadoNombre = empleados.find((e) => String(e.id) === String(empleadoId))?.nombre
    || (String(empleadoId) === String(yo?.id) ? yo?.nombre || '' : '');

  // Listas de apoyo
  const [clientes, setClientes] = useState<any[]>(_cacheCatalogosServic.clientes || []);
  const [bienes, setBienes] = useState<any[]>([]);
  const [trabajadores, setTrabajadores] = useState<any[]>(_cacheCatalogosServic.trabajadores || []);
  const [productos, setProductos] = useState<any[]>(_cacheCatalogosServic.productos || []);

  // 27/11/2026 (dueño): en Salidas el buscador muestra SOLO el producto real, ya no el clon «TUBO x5».
  // La presentación queda como dato del producto: se ve en la lista («1 TUBO = 5 M») y se elige en la
  // fila ya agregada. La BD y el almacén siguen en metros, igual que antes (sin tocar SQL).
  const productosBuscables = useMemo(() => productos as any[], [productos]);

  /** Presentación válida de un producto (en los datos hay una sola: TUBO x5, ROLLO x100, etc.). */
  const presPorProducto = useMemo(() => {
    const mapa = new Map<number, Presentacion>();
    for (const p of productos as any[]) {
      const pr = presentacionesValidas(p?.presentaciones)[0];
      if (pr) mapa.set(Number(p.id), pr);
    }
    return mapa;
  }, [productos]);
  const presDeProducto = (productId: number | null | undefined) =>
    productId == null ? undefined : presPorProducto.get(Number(productId));
  const presDeItem = (it: { product_id?: number | null }) => presDeProducto(it.product_id);

  // Items agregados
  const [items, setItems] = useState<{
    // id: solo existe en materiales que ya estaban guardados (al editar con «Continuar salida»).
    // Sirve para que fn_editar_salida ajuste el stock por diferencia en vez de crear otro material.
    id?: number;
    batch_id?: number | null;
    product_id: number | null;
    descripcion: string;
    unidad: string;
    cantidad: number;          // siempre en la unidad real del producto (metros), para stock y BD
    costo_unitario: number;
    es_externo: boolean;
    modoPres?: boolean;        // true = la fila se muestra en la presentación (1 TUBO), no en metros
  }[]>([]);

  // Dueño 24/11/2026: al agregar un producto no podía borrar el "1" para escribir otro número.
  // La cantidad se controla con texto mientras se edita (clave estable por producto), así se puede
  // borrar y volver a escribir sin que React reponga el valor viejo. Al salir del campo se suelta.
  const [cantidadEditando, setCantidadEditando] = useState<Record<string, string>>({});
  // 25/11/2026: si borra todo y sale del campo, se repone la cantidad original (25) y no el "2" a medias.
  const cantidadAlEntrar = useRef<Record<string, number>>({});
  const claveItem = (it: { product_id?: number | null; descripcion?: string }, idx: number) =>
    it.product_id != null ? `p${it.product_id}` : `d${it.descripcion || idx}`;

  // 24/11/2026: se quitó «1 UND = N M». La unidad del producto ya es la real (manguera = M).
  // 27/11/2026: el botón de la columna Unidad alterna entre M (resaltado por defecto) y la presentación
  // (TUBO/ROLLO). En presentación SOLO se permiten enteros; por metros se pueden usar decimales.

  // Inputs para agregar item (modo SUNAT)
  const [busquedaProd, setBusquedaProd] = useState('');
  const [prodSeleccionado, setProdSeleccionado] = useState<any | null>(null);
  const [indiceSugerencia, setIndiceSugerencia] = useState(0);
  // Cuando llegan fotos nuevas a la memoria, volver a dibujar las miniaturas
  const [, setFotosVersion] = useState(0);
  useEffect(() => {
    const alLlegar = () => setFotosVersion((v) => v + 1);
    window.addEventListener('siumax-fotos-actualizadas', alLlegar);
    return () => window.removeEventListener('siumax-fotos-actualizadas', alLlegar);
  }, []);
  // La sugerencia elegida con ↑ ↓ siempre a la vista (las filas con foto son más altas)
  useEffect(() => {
    document.getElementById(`sugerencia-salida-${indiceSugerencia}`)?.scrollIntoView({ block: 'nearest' });
  }, [indiceSugerencia]);
  const [cantItem, setCantItem] = useState('1');
  // 27/11/2026 (dueño): la unidad se elige en el buscador, ANTES de agregar (TUBO / M).
  // true = lo escrito cuenta presentaciones (1 tubo); false = lo escrito es metros directos.
  const [modoPresBusqueda, setModoPresBusqueda] = useState(true);
  const [esExterno, setEsExterno] = useState(false);
  const [descExterno, setDescExterno] = useState('');
  const [unidadExterno, setUnidadExterno] = useState('UNID');
  const [costoExterno, setCostoExterno] = useState('0');

  const [guardando, setGuardando] = useState(false);
  // Ref (no solo estado): F10 dos veces o dos clics seguidos no deben llamar dos veces a la RPC.
  const guardandoRef = useRef(false);
  const [tieneBorrador, setTieneBorrador] = useState(false);

  const inputBuscarRef = useRef<HTMLInputElement>(null);
  const inputCantRef = useRef<HTMLInputElement>(null);
  const inputBuscarClienteRef = useRef<HTMLInputElement>(null);
  // La lista de clientes se dibuja como capa flotante (portal) sobre el modal: no ocupa espacio y no la recorta
  // el overflow-y-auto del formulario. El dueño pidió que aparezca "como encima", sin mover nada (19/11/2026).
  const cajaBuscarClienteRef = useRef<HTMLDivElement>(null);
  const listaClientesRef = useRef<HTMLDivElement>(null);
  const [posListaCliente, setPosListaCliente] = useState({ top: 0, left: 0, width: 0 });

  // Clientes que salen en el desplegable; coincideBusqueda tolera tildes y mayúsculas, como en Caja.
  const clientesFiltrados = useMemo(() => {
    const q = busquedaCliente.trim();
    const base = q ? clientes.filter((c) => coincideBusqueda([c.name, c.dni, c.ruc], q)) : clientes;
    return base.slice(0, 60);
  }, [clientes, busquedaCliente]);

  // Anclar la capa al cuadro de búsqueda. Se recalcula al abrir, al cambiar el número de sugerencias,
  // al redimensionar y al desplazarse (incluido el scroll interior del modal: addEventListener con capture).
  useLayoutEffect(() => {
    if (!clienteListaAbierta || !busquedaCliente.trim()) return;
    const actualizar = () => {
      const caja = cajaBuscarClienteRef.current;
      if (!caja) return;
      const r = caja.getBoundingClientRect();
      const alto = listaClientesRef.current?.offsetHeight || 240;
      const cabeAbajo = window.innerHeight - r.bottom >= alto + 8;
      const cabeArriba = r.top >= alto + 8;
      const arriba = !cabeAbajo && cabeArriba;
      const deseado = arriba ? r.top - alto - 4 : r.bottom + 4;
      setPosListaCliente({
        top: Math.max(8, Math.min(deseado, window.innerHeight - alto - 8)),
        left: r.left,
        width: r.width,
      });
    };
    actualizar();
    window.addEventListener('resize', actualizar);
    window.addEventListener('scroll', actualizar, true);
    return () => {
      window.removeEventListener('resize', actualizar);
      window.removeEventListener('scroll', actualizar, true);
    };
  }, [clienteListaAbierta, clientesFiltrados.length, busquedaCliente]);

  // 193 (dueño 19/11/2026): al recorrer el desplegable con ↑↓, la opción resaltada tiene que verse.
  // La capa flotante tiene scroll propio (max-h-60); sin esto el resaltado baja pero la lista se queda arriba.
  useEffect(() => {
    if (!clienteListaAbierta) return;
    const id = indiceCliente < clientesFiltrados.length
      ? `sugerencia-cliente-${indiceCliente}`
      : 'sugerencia-cliente-nota';
    document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  }, [indiceCliente, clienteListaAbierta, clientesFiltrados.length]);

  // Si el borrador o "Continuar" ya traía cliente registrado, mostrar su nombre en el cuadro en cuanto llegue el catálogo.
  useEffect(() => {
    if (!customerId || busquedaCliente.trim()) return;
    const cli = clientes.find((c) => String(c.id) === String(customerId));
    if (cli) {
      setBusquedaCliente(cli.name || '');
    } else if (String(customerId) === String(ID_CLIENTE_NOTA) && clienteLibre.trim()) {
      // El cliente interno no está en el catálogo (activo=false): se muestra el nombre escrito en la nota.
      setBusquedaCliente(clienteLibre.trim());
    }
  }, [clientes, customerId, clienteLibre]);

  // Cargar datos al abrir
  useEffect(() => {
    if (isOpen) {
      setBusquedaCliente('');
      setClienteListaAbierta(false);
      setIndiceCliente(0);
      setEmpleadoId(yo?.id || '');
      cargarCatalogos();
      if (salidaRaiz) {
        setTipo(salidaRaiz.tipo);
        setCustomerId(salidaRaiz.customer_id);
        // Si se continúa una nota, se conserva el nombre que el dueño puso (224/esta corrección).
        setClienteLibre(esSalidaNota(salidaRaiz) ? nombreClienteSalida(salidaRaiz, '') : '');
        setBienId(salidaRaiz.bien_id || '');
        // Si el «bien» se guardó solo como nota (ATIENDE: …), el cuadro libre debe conservar el nombre.
        setBienLibre(salidaRaiz.bien_id ? '' : valorEtiquetaNota(salidaRaiz.observaciones, 'ATIENDE'));
        setDireccion(direccionLegible(salidaRaiz.direccion));
        setUbicacion(salidaRaiz.ubicacion || '');
        // Al editar se conservan la fecha y la nota originales. No se agrega una nueva etiqueta
        // «Continuación de…»: solo se quitan CLIENTE:/ATIENDE: porque se vuelven a armar al guardar.
        setFecha(String(salidaRaiz.fecha || '').slice(0, 10) || new Date().toISOString().slice(0, 10));
        setObservaciones(sinEtiquetasNota(salidaRaiz.observaciones));
        // Conservar el empleado responsable original si sigue activo en la lista.
        const empleadoOriginal = empleados.find(
          (e) => String(e.nombre || '').trim().toLowerCase() === String(salidaRaiz.usuario || '').trim().toLowerCase()
        );
        setEmpleadoId(String(empleadoOriginal?.id ?? yo?.id ?? ''));
        if (salidaRaiz.trabajadores) {
          setTrabajadoresSeleccionados(salidaRaiz.trabajadores.map((t) => t.trabajador_id));
        }
        // «Continuar salida» ahora EDITAR la salida original (mismo código), no crea una copia.
        // Por eso se conserva el id de cada material: fn_editar_salida ajusta el stock por diferencia.
        setItems((salidaRaiz.items || []).map((it) => ({
          id: it.id,
          batch_id: it.batch_id ?? null,
          product_id: it.product_id ?? null,
          descripcion: it.descripcion,
          unidad: it.unidad,
          cantidad: Number(it.cantidad) || 0,
          costo_unitario: Number(it.costo_unitario) || 0,
          es_externo: !!it.es_externo,
        })));
        setTieneBorrador(false);
      } else if (datosIniciales) {
        setTipo(datosIniciales.tipo || 'SERVICIO');
        setCustomerId(
          datosIniciales.customerId
            || (datosIniciales.clienteLibre?.trim() ? ID_CLIENTE_NOTA : '')
        );
        setClienteLibre(datosIniciales.clienteLibre || '');
        if (datosIniciales.clienteLibre) setBusquedaCliente(datosIniciales.clienteLibre);
        setBienId(datosIniciales.bienId || '');
        setBienLibre(datosIniciales.bienLibre || '');
        setDireccion(direccionLegible(datosIniciales.direccion));
        setUbicacion(datosIniciales.ubicacion || '');
        setObservaciones(datosIniciales.observaciones || '');
        if (datosIniciales.trabajadoresIds) {
          setTrabajadoresSeleccionados(datosIniciales.trabajadoresIds);
        }
        setItems([]);
        setTieneBorrador(false);
      } else {
        // Intentar recuperar borrador guardado automáticamente
        const borradorGuardado = localStorage.getItem(CLAVE_BORRADOR_SALIDA);
        if (borradorGuardado) {
          try {
            const b = JSON.parse(borradorGuardado);
            if (b) {
              if (b.tipo) setTipo(b.tipo);
              // 192 (dueño 19/11/2026): manda lo que se VE en el buscador. Si el dueño borró el nombre,
              // el borrador guarda busquedaCliente='' y NO se recupera ni cliente ni nota (no reaparece).
              // Si no lo borró, se mantiene tal como lo dejó: escrito a secas o registrado como nota.
              const nombreGuardado = typeof b.busquedaCliente === 'string'
                ? b.busquedaCliente
                : (b.clienteLibre || ''); // borradores anteriores a esta fase
              setBusquedaCliente(nombreGuardado);
              if (nombreGuardado.trim()) {
                // 224: borradores anteriores guardaron la nota sin customerId; se les asigna el cliente interno.
                setCustomerId(b.customerId || ID_CLIENTE_NOTA);
                if (b.clienteLibre) setClienteLibre(b.clienteLibre);
              } else {
                setCustomerId('');
                setClienteLibre('');
              }
              if (b.bienId) setBienId(b.bienId);
              if (b.bienLibre) setBienLibre(b.bienLibre);
              if (b.direccion) setDireccion(direccionLegible(b.direccion));
              if (b.ubicacion) setUbicacion(b.ubicacion);
              if (b.fecha) setFecha(b.fecha);
              if (b.empleadoId) setEmpleadoId(b.empleadoId);
              if (b.observaciones) setObservaciones(b.observaciones);
              if (Array.isArray(b.trabajadoresSeleccionados)) setTrabajadoresSeleccionados(b.trabajadoresSeleccionados);
              if (Array.isArray(b.items) && b.items.length > 0) {
                setItems(b.items);
                setTieneBorrador(true);
              }
            }
          } catch (e) {
            console.error('Error cargando borrador local:', e);
          }
        } else {
          // Reset limpio
          setTipo('SERVICIO');
          setCustomerId('');
          setClienteLibre('');
          setBienId('');
          setBienLibre('');
          setDireccion('');
          setUbicacion('');
          setObservaciones('');
          setTrabajadoresSeleccionados([]);
          setItems([]);
          setTieneBorrador(false);
        }
      }
      setTimeout(() => {
        // 10/12/2026: el Cliente va primero, el selector empieza ahí. Si ya trae un nombre (borrador o
        // edición) la lista de sugerencias no se abre sola: se abre al escribir.
        document.getElementById('buscar-cliente-salida')?.focus();
        setClienteListaAbierta(false);
      }, 50);
    }
  }, [isOpen, salidaRaiz, datosIniciales, yo?.id]);

  // Herramientas elegidas: se empieza vacío cada vez que se abre la ventana.
  useEffect(() => { if (isOpen) setHerramientasSalida([]); }, [isOpen, salidaRaiz]);

  // Auto-guardado en tiempo real en localStorage (Regla: "Que se guarde todo")
  useEffect(() => {
    if (!isOpen || salidaRaiz || datosIniciales) return;
    // 192: el nombre escrito también se guarda, para que se mantenga si no lo borra. Si lo borró, se guarda
    // vacío y sin referencias, para que no reaparezca al recargar (ni el efecto del cliente lo vuelva a poner).
    const sinNombre = !busquedaCliente.trim();
    if (customerId || busquedaCliente.trim() || items.length > 0 || direccion || observaciones || trabajadoresSeleccionados.length > 0) {
      const dataBorrador = {
        tipo,
        customerId: sinNombre ? '' : customerId,
        clienteLibre: sinNombre ? '' : clienteLibre,
        busquedaCliente,
        bienId,
        bienLibre,
        direccion,
        ubicacion,
        fecha,
        observaciones,
        trabajadoresSeleccionados,
        empleadoId,
        items,
      };
      try {
        localStorage.setItem(CLAVE_BORRADOR_SALIDA, JSON.stringify(dataBorrador));
        setTieneBorrador(true);
      } catch (e) {
        console.error('Error guardando borrador:', e);
      }
    } else {
      // Si el dueño quita todos los materiales (u otros datos), el borrador viejo ya no sirve:
      // borrarlo también, o el material reaparece al volver a abrir (17/11/2026).
      try {
        if (localStorage.getItem(CLAVE_BORRADOR_SALIDA)) {
          localStorage.removeItem(CLAVE_BORRADOR_SALIDA);
          setTieneBorrador(false);
        }
      } catch (e) {
        console.error('Error limpiando borrador vacío:', e);
      }
    }
  }, [isOpen, tipo, customerId, clienteLibre, busquedaCliente, bienId, bienLibre, direccion, ubicacion, fecha, observaciones, trabajadoresSeleccionados, empleadoId, items, salidaRaiz, datosIniciales]);

  // Deja la ventana lista para registrar otra salida sin cerrarla. Se usa al limpiar el borrador
  // y al guardar con «Guardar y otra» (mensaje opcional: en ese caso se espera a que se cierre el aviso).
  const reiniciarFormulario = (mensaje?: string) => {
    try {
      localStorage.removeItem(CLAVE_BORRADOR_SALIDA);
    } catch {}
    setTipo('SERVICIO');
    setCustomerId('');
    setBusquedaCliente('');
    setClienteListaAbierta(false);
    setIndiceCliente(0);
    setClienteLibre('');
    setBienId('');
    setBienLibre('');
    setDireccion('');
    setUbicacion('');
    setObservaciones('');
    setTrabajadoresSeleccionados([]);
    setEmpleadoId(yo?.id || '');
    setItems([]);
    setHerramientasSalida([]);
    setBusquedaProd('');
    setProdSeleccionado(null);
    setTieneBorrador(false);
    if (mensaje) avisar(mensaje);
    setTimeout(() => {
      inputBuscarClienteRef.current?.focus();
    }, mensaje ? 120 : 50);
  };

  const limpiarBorrador = () => reiniciarFormulario('Borrador limpiado. Formulario listo desde cero.');

  const cargarCatalogos = async () => {
    try {
      // 24/11/2026 (220): los nombres siguen el ORDEN de las consultas para que empleados y productos
      // no se vuelvan a intercambiar (eso hizo que el desplegable saliera grande y vacío en el sitio).
      const [resCli, resTrab, resEmpleados, resProductos] = await Promise.all([
        supabase.from('customers').select('id, name, dni, ruc, direccion').eq('activo', true).order('name'),
        supabase.from('trabajadores').select('id, nombre, cargo').eq('estado', 'ACTIVO').order('nombre'),
        supabase.from('empleados_publico').select('id, nombre, email, rol, estado').eq('estado', 'ACTIVO').order('nombre'),
        // Sin la foto (image_url pesa mucho: MEMORIA-IA 63) y en bloques, para no cortarse en 1.000 productos.
        // Solo activos: los borrados en Inventario quedan con is_active = 0 y no deben salir aquí (17/11/2026).
        traerTodo(() => supabase.from('products').select('id, name, code, unit, quantity, cost_price, image_path, presentaciones').eq('is_active', 1).order('name').order('id')),
      ]);

      if (resCli.data) {
        setClientes(resCli.data);
        _cacheCatalogosServic.clientes = resCli.data;
      }
      if (resTrab.data) {
        setTrabajadores(resTrab.data);
        _cacheCatalogosServic.trabajadores = resTrab.data;
      }
      if (resProductos.data) {
        setProductos(resProductos.data);
        _cacheCatalogosServic.productos = resProductos.data;
        void sincronizarFotosFaltantes(resProductos.data); // baja solo las fotos que aún no están en la PC
      }
      if (resEmpleados.data) {
        setEmpleados(resEmpleados.data);
        _cacheCatalogosServic.empleados = resEmpleados.data;
      }
      _cacheCatalogosServic.timestamp = Date.now();
    } catch (err) {
      console.error('Error cargando catálogos:', err);
    }
  };

  // Cargar bienes cuando cambia el cliente (18/11/2026: antes solo traía los ACTIVO y por eso salía una sola opción;
  // ahora salen TODOS los bienes del cliente, con su estado, para que el trabajador pueda elegir).
  useEffect(() => {
    if (customerId) {
      supabase
        .from('bienes_cliente')
        .select('*')
        .eq('customer_id', customerId)
        .then(({ data }: { data: any }) => {
          setBienes(data || []);
          if (data && data.length > 0 && !bienId) {
            setBienId(data[0].id);
            if (data[0].direccion) setDireccion(direccionLegible(data[0].direccion));
            if (data[0].ubicacion) setUbicacion(data[0].ubicacion);
          }
        });

      const cli = clientes.find((c) => c.id === Number(customerId));
      if (cli && cli.direccion && !direccion) {
        setDireccion(direccionLegible(cli.direccion));
      }
    } else {
      setBienes([]);
      setBienId('');
    }
  }, [customerId]);

  const toggleTrabajador = (id: number) => {
    setTrabajadoresSeleccionados((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  };

  // Filtro de productos (24/11/2026): usa el buscador flexible del sistema, que tolera
  // tildes, mayúsculas, espacios de más y palabras separadas. Antes un `includes` simple
  // hacía que no apareciera un producto con el nombre casi igual.
  const termino = busquedaProd.trim();
  const prodsFiltrados = termino
    ? buscarYOrdenar(productosBuscables, termino, (p) => [p.name, p.code]).slice(0, 8)
    : [];

  useEffect(() => {
    setIndiceSugerencia(0);
  }, [busquedaProd]);

  // Selección rápida de producto
  const seleccionarProducto = (p: any) => {
    setProdSeleccionado(p);
    setBusquedaProd(p.name);
    // Salto directo a cantidad con todo el texto seleccionado
    setTimeout(() => {
      if (inputCantRef.current) {
        inputCantRef.current.focus();
        inputCantRef.current.select();
      }
    }, 30);
  };

  // ── Control de stock (11/12/2026, dueño: «productos agotados igual me deja ingresarlos») ──
  const numCorto = (n: number) => String(Number(n.toFixed(3)));
  // Al EDITAR una salida, lo que ya tenía guardado ya salió del almacén: cuenta como disponible para ella.
  const yaGuardadoEnSalida = (idProd: number) => (salidaRaiz?.items || [])
    .filter((x) => !x.es_externo && Number(x.product_id) === idProd)
    .reduce((a, x) => a + (Number(x.cantidad) || 0), 0);
  // Devuelve el aviso si `cantidad` (en la unidad real) + lo demás de ese producto en la lista pasa el stock.
  // `sinIndice`: la fila que se está cambiando (no se suma dos veces); -1 = material nuevo.
  const excedeStock = (idProd: number, cantidad: number, sinIndice: number): string | null => {
    if (!idProd) return null;
    const prod = productos.find((p) => Number(p.id) === idProd);
    if (!prod) return null; // sin datos del producto: lo decide el servidor
    const hay = (Number(prod.quantity) || 0) + yaGuardadoEnSalida(idProd);
    const enLista = items
      .filter((x, i) => i !== sinIndice && !x.es_externo && Number(x.product_id) === idProd)
      .reduce((a, x) => a + (Number(x.cantidad) || 0), 0);
    if (enLista + cantidad <= hay + 0.0001) return null;
    const u = prod.unit || 'UND';
    if (hay <= 0) return `«${prod.name}» está AGOTADO (stock 0). No se puede sacar.`;
    return `Stock insuficiente de «${prod.name}»: solo hay ${numCorto(hay)} ${u}`
      + (enLista > 0 ? ` y ya tienes ${numCorto(enLista)} ${u} en la lista` : '') + '.';
  };

  // Agregar item a la tabla (con teclado o clic)
  const handleAgregarItem = () => {
    if (esExterno) {
      if (!descExterno.trim()) {
        avisar('Escribe la descripción del material externo');
        document.getElementById('input-desc-material-externo')?.focus();
        return;
      }
      const c = parseFloat(cantItem);
      if (isNaN(c) || c <= 0) {
        avisar('Cantidad inválida');
        document.getElementById('input-cant-item-externo')?.focus();
        return;
      }
      // El material nuevo entra ARRIBA (pedido del dueño 18/11/2026), no abajo de la lista.
      setItems((prev) => [
        {
          product_id: null,
          descripcion: descExterno.trim().toUpperCase(),
          unidad: unidadExterno.trim().toUpperCase() || 'UNID',
          cantidad: c,
          costo_unitario: parseFloat(costoExterno) || 0,
          es_externo: true,
        },
        ...prev,
      ]);
      setDescExterno('');
      setCantItem('1');
      setCostoExterno('0');
      setTimeout(() => {
        document.getElementById('input-desc-material-externo')?.focus();
      }, 50);
    } else {
      let prodAAgregar = prodSeleccionado;
      if (!prodAAgregar && prodsFiltrados.length > 0) {
        prodAAgregar = prodsFiltrados[indiceSugerencia] || prodsFiltrados[0];
      }
      if (!prodAAgregar) {
        avisar('Busca o selecciona un producto con código o nombre');
        inputBuscarRef.current?.focus();
        return;
      }
      const c = parseFloat(cantItem);
      if (isNaN(c) || c <= 0) {
        avisar('Cantidad inválida');
        inputCantRef.current?.focus();
        return;
      }

      const idReal = prodAAgregar.productoId != null ? Number(prodAAgregar.productoId) : Number(prodAAgregar.id);
      const prodBase = productos.find((p) => Number(p.id) === idReal);
      // 27/11/2026: la presentación se lee del producto real (el buscador ya no trae el clon «x5»).
      // Lo escrito cuenta presentaciones (1 tubo) y se guarda en METROS para no mezclar unidades en stock.
      const pres = presDeProducto(idReal);
      const factor = pres?.factor || 1;
      // 27/11/2026 (dueño): el botón del buscador decide si lo escrito cuenta TUBOS o es METROS.
      const enPresentacion = factor > 1 && modoPresBusqueda;
      if (enPresentacion && !Number.isInteger(c)) {
        avisar(`En ${pres?.unidad || 'presentación'} solo se permite un número entero. Cambia la unidad a ${prodBase?.unit || 'M'} para decimales.`);
        inputCantRef.current?.focus();
        return;
      }
      const metros = Number((c * (enPresentacion ? factor : 1)).toFixed(4));
      // 11/12/2026 (dueño, error crítico): antes solo se revisaba en productos con presentación (tubos);
      // un producto por unidad AGOTADO entraba igual. Ahora se revisa SIEMPRE, sumando lo que ya está en la lista.
      const faltaStock = excedeStock(idReal, metros, -1);
      if (faltaStock) {
        avisar(faltaStock);
        inputCantRef.current?.focus();
        return;
      }

      setItems((prev) => {
        // Si ya existe el producto, sumar metros y SUBIRLO a la primera fila; si es nuevo, entra arriba.
        // (pedido del dueño 18/11/2026: "cuando agrego un producto se agrega desde abajo debe ingresarse desde arriba")
        const idxExistente = prev.findIndex((it) => Number(it.product_id) === idReal);
        if (idxExistente !== -1) {
          const actual = prev[idxExistente];
          const cantidadFinal = Number((actual.cantidad + metros).toFixed(4));
          // Si la suma ya no da tubos enteros, se muestra en metros para no perder decimales.
          const modoPresFinal = !!pres && enPresentacion
            && Number.isInteger(Number((cantidadFinal / factor).toFixed(4)));
          const actualizado = {
            ...actual,
            cantidad: cantidadFinal,
            modoPres: modoPresFinal,
          };
          return [actualizado, ...prev.filter((_, i) => i !== idxExistente)];
        } else {
          return [
            {
              product_id: idReal,
              descripcion: prodAAgregar.name,
              unidad: prodBase?.unit || 'M',
              cantidad: metros,
              costo_unitario: Number(prodBase?.cost_price ?? prodAAgregar.cost_price ?? 0),
              es_externo: false,
              // La fila sale en la unidad que eligió en el buscador (TUBO o M).
              modoPres: enPresentacion,
            },
            ...prev,
          ];
        }
      });

      // Limpiar y devolver el foco inmediatamente al buscador para el siguiente producto
      setProdSeleccionado(null);
      setBusquedaProd('');
      setCantItem('1');
      setTimeout(() => {
        if (inputBuscarRef.current) {
          inputBuscarRef.current.focus();
        }
      }, 30);
    }
  };

  // Producto que se agregaría si se aprieta Enter ahora (el ya elegido o la sugerencia activa).
  const prodEnBuscador = prodSeleccionado || (prodsFiltrados.length > 0
    ? (prodsFiltrados[indiceSugerencia] || prodsFiltrados[0])
    : null);
  const idProdEnBuscador = prodEnBuscador ? Number(prodEnBuscador.productoId ?? prodEnBuscador.id) : null;
  const presEnBuscador = presDeProducto(idProdEnBuscador);
  const prodBaseEnBuscador = productos.find((p) => Number(p.id) === idProdEnBuscador);
  const unidadBaseEnBuscador = prodBaseEnBuscador?.unit || 'M';

  // Manejo de teclado en el buscador de productos (flechas, Enter, escáner)
  const handleKeyDownBuscador = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // ↑ ↓ eligen en la lista solo si está abierta; si no, mueven el selector a los campos de arriba / abajo
    // (antes se quedaban siempre en el buscador: dueño, 13/11/2026)
    const listaAbierta = prodsFiltrados.length > 0 && !prodSeleccionado;
    if (e.key === 'ArrowDown' && listaAbierta) {
      e.preventDefault();
      setIndiceSugerencia((prev) => (prev + 1) % prodsFiltrados.length);
    } else if (e.key === 'ArrowUp' && listaAbierta) {
      e.preventDefault();
      setIndiceSugerencia((prev) => (prev - 1 + prodsFiltrados.length) % prodsFiltrados.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (prodsFiltrados.length > 0) {
        const itemElegido = prodsFiltrados[indiceSugerencia] || prodsFiltrados[0];
        seleccionarProducto(itemElegido);
      } else if (prodSeleccionado) {
        if (inputCantRef.current) {
          inputCantRef.current.focus();
          inputCantRef.current.select();
        }
      }
    } else if (e.key === 'Escape') {
      setBusquedaProd('');
      setProdSeleccionado(null);
    }
  };

  // Cámara del celular: same código que la Caja, 100 % sin internet.
  const handleScanCamara = (codigo: string) => {
    const p = buscarProductoPorCodigo(productosBuscables as any[], codigo);
    if (p) {
      seleccionarProducto(p);
    } else {
      setBusquedaProd(codigo);
      setProdSeleccionado(null);
      setTimeout(() => inputBuscarRef.current?.focus(), 30);
    }
  };

  // Tecla Enter en el campo de cantidad
  const handleKeyDownCant = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAgregarItem();
    }
  };

  // Lo que se VE en la fila: si está en presentación, se divide entre el factor (5 M / 5 = 1 TUBO).
  // Por debajo SIEMPRE se guarda en metros, que es lo que descuenta el almacén.
  const cantidadVisible = (it: { cantidad: number; modoPres?: boolean; product_id?: number | null }) => {
    const pr = it.modoPres ? presDeItem(it) : undefined;
    return Number((pr ? it.cantidad / pr.factor : it.cantidad).toFixed(4));
  };
  const unidadVisible = (it: { unidad: string; modoPres?: boolean; product_id?: number | null }) =>
    it.modoPres && presDeItem(it) ? presDeItem(it)!.unidad : it.unidad;

  // Edición directa de cantidad en la tabla
  const handleModificarCantidad = (index: number, nuevaCantidad: number) => {
    if (isNaN(nuevaCantidad) || nuevaCantidad <= 0) return;
    const pr = items[index]?.modoPres ? presDeItem(items[index]) : undefined;
    // Dueño 27/11/2026: salir por unidad (TUBO/ROLLO) NO permite decimales; por metros sí.
    if (pr && !Number.isInteger(nuevaCantidad)) return;
    const metros = pr
      ? Number((nuevaCantidad * pr.factor).toFixed(4))
      : Number(nuevaCantidad.toFixed(4));
    const faltaStock = items[index]?.es_externo ? null : excedeStock(Number(items[index]?.product_id), metros, index);
    if (faltaStock) { avisar(faltaStock); return; }
    setItems((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], cantidad: metros };
      return copia;
    });
  };

  // Al salir del campo: guarda el número escrito; si quedó vacío, devuelve el valor de entrada.
  // Así borrar "25" deja el campo vacío mientras se edita y no se guarda el "2" intermedio.
  const confirmarCantidadFila = (clave: string, index: number, texto: string) => {
    const valor = parseFloat(texto);
    const it = items[index];
    const pr = it?.modoPres ? presDeItem(it) : undefined;
    if (pr && !isNaN(valor) && !Number.isInteger(valor)) {
      avisar(`En ${pr.unidad} solo se permite un número entero, sin decimales. Para metros, cambia la unidad a ${it.unidad}.`);
      return;
    }
    if (!isNaN(valor) && valor > 0) {
      handleModificarCantidad(index, valor);
    } else if (cantidadAlEntrar.current[clave] != null) {
      handleModificarCantidad(index, cantidadAlEntrar.current[clave]);
    }
  };

  const handlePasoCantidad = (index: number, delta: number) => {
    const pr = items[index]?.modoPres ? presDeItem(items[index]) : undefined;
    const paso = pr ? pr.factor : 1; // en TUBO, +1 suma un tubo entero (5 M)
    const it = items[index];
    if (delta > 0 && it && !it.es_externo) {
      const faltaStock = excedeStock(Number(it.product_id), Number((it.cantidad + delta * paso).toFixed(4)), index);
      if (faltaStock) { avisar(faltaStock); return; }
    }
    setItems((prev) => {
      const copia = [...prev];
      const nueva = Math.max(paso, Number((copia[index].cantidad + delta * paso).toFixed(4)));
      copia[index] = { ...copia[index], cantidad: nueva };
      return copia;
    });
  };

  // Botón de la columna Unidad: alterna M (resaltado al agregar) ↔ TUBO/ROLLO (enteros).
  const handleToggleUnidad = (index: number) => {
    const it = items[index];
    const pr = presDeItem(it);
    if (!pr) return;
    if (it.modoPres) {
      setItems((prev) => prev.map((x, i) => (i === index ? { ...x, modoPres: false } : x)));
    } else {
      const tubos = it.cantidad / pr.factor;
      const enteros = Math.max(1, Math.ceil(Number(tubos.toFixed(4))));
      const metros = Number((enteros * pr.factor).toFixed(4));
      if (Math.abs(tubos - enteros) > 0.0001) {
        avisar(`Solo se sale por ${pr.unidad} en enteros. Se ajustó a ${enteros} ${pr.unidad} (${metros} ${it.unidad}).`);
      }
      setItems((prev) => prev.map((x, i) => (i === index ? { ...x, modoPres: true, cantidad: metros } : x)));
    }
    setTimeout(() => {
      const input = document.getElementById(`input-cantidad-item-${claveItem(it, index)}`) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }, 30);
  };

  const handleEliminarItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Regla 9 de SiuMax: Enter es como un clic, el selector se queda en el campo
  const handleKeyDownForm = (e: React.KeyboardEvent<HTMLElement>, _id?: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    }
  };

  // 191 (dueño 19/11/2026): al elegir una opción el selector BAJA al campo siguiente y la vista se desplaza
  // para que se vea lo que continúa. Se espera un instante a que React termine el render: "Lo que se atiende"
  // está deshabilitado hasta que haya customerId, y un campo deshabilitado no puede recibir el foco.
  const bajarAlCampoSiguiente = (id: string) => {
    setTimeout(() => {
      const destino = document.getElementById(id) as HTMLElement | null;
      if (!destino || (destino as HTMLInputElement).disabled) return;
      destino.focus({ preventScroll: true });
      destino.scrollIntoView({ block: 'nearest' });
    }, 30);
  };

  // Buscador de cliente: Enter o clic elige la sugerencia; el id queda para la base y el nombre se ve en el cuadro.
  const elegirCliente = (c: any) => {
    setCustomerId(Number(c.id));
    setBusquedaCliente(c.name || `${c.dni || ''} ${c.ruc || ''}`.trim());
    setClienteListaAbierta(false);
    setIndiceCliente(0);
    // La nota se conserva: si el dueño elige un cliente real después, ese id manda; el nombre sigue en la nota.
    bajarAlCampoSiguiente('select-tipo-salida'); // 10/12/2026: después del Cliente viene el Tipo de trabajo
  };

  // Última opción del desplegable: registra el nombre escrito como nota y le pone el cliente interno invisible
  // como referencia para que la base acepte la salida. No crea un cliente nuevo ni lo muestra en la lista.
  const elegirClienteNota = () => {
    const nombre = busquedaCliente.trim();
    if (!nombre) return;
    setCustomerId(ID_CLIENTE_NOTA);
    setClienteLibre(nombre);
    setClienteListaAbierta(false);
    setIndiceCliente(0);
    bajarAlCampoSiguiente('select-tipo-salida'); // 10/12/2026: después del Cliente viene el Tipo de trabajo
  };

  const handleKeyDownBuscarCliente = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const hayTexto = !!busquedaCliente.trim();
    const total = clientesFiltrados.length + (hayTexto ? 1 : 0); // el +1 es «Registrar como nota»
    const lista = clienteListaAbierta && total > 0;
    if (e.key === 'ArrowDown' && lista) {
      if (indiceCliente < total - 1) {
        e.preventDefault();
        setIndiceCliente(indiceCliente + 1);
      } else {
        // Borde de la lista: cerrarla y NO frenar la tecla, para que las flechas globales bajen al campo siguiente.
        // Si se hiciera preventDefault aquí, el selector se quedaría siempre dentro del buscador.
        setClienteListaAbierta(false);
        setIndiceCliente(0);
      }
    } else if (e.key === 'ArrowUp' && lista) {
      if (indiceCliente > 0) {
        e.preventDefault();
        setIndiceCliente(indiceCliente - 1);
      } else {
        setClienteListaAbierta(false);
        setIndiceCliente(0);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (lista) {
        if (indiceCliente < clientesFiltrados.length) {
          elegirCliente(clientesFiltrados[indiceCliente] || clientesFiltrados[0]);
        } else {
          elegirClienteNota();
        }
      }
    } else if (e.key === 'Escape') {
      setClienteListaAbierta(false);
    }
  };

  // Guardar la salida (RPC en backend). continuarConOtra=true es el botón de la cabecera:
  // guarda igual que F10, pero salta la vista previa y deja el formulario limpio para la siguiente.
  const handleGuardarSalida = async (continuarConOtra = false) => {
    if (guardandoRef.current) return;
    if (!customerId) {
      avisar(clienteLibre.trim()
        ? 'Registra el nombre como nota desde la lista para guardar la salida'
        : 'Busca y elige un cliente, o escribe el nombre y elige «Registrar como nota» en la lista');
      inputBuscarClienteRef.current?.focus();
      return;
    }
    if (!empleadoId || !empleadoNombre.trim()) {
      avisar('Elige el empleado responsable de la salida');
      document.getElementById('select-empleado-salida')?.focus();
      return;
    }
    if (trabajadoresSeleccionados.length === 0) {
      avisar('Asigna al menos un trabajador a la salida');
      return;
    }
    if (items.length === 0 && herramientasSalida.length === 0) {
      avisar('Agrega al menos un material, repuesto o herramienta a la salida');
      inputBuscarRef.current?.focus();
      return;
    }
    // 27/11/2026: si la fila está en TUBO/ROLLO, no se permite salir con decimales (los metros sí).
    const itemConDecimal = items.find((it) => {
      const pr = it.modoPres ? presDeItem(it) : undefined;
      return pr && !Number.isInteger(Number((it.cantidad / pr.factor).toFixed(4)));
    });
    if (itemConDecimal) {
      const pr = presDeItem(itemConDecimal)!;
      avisar(`«${itemConDecimal.descripcion}» está en ${pr.unidad} con decimales. Usa un número entero o cambia la unidad a ${itemConDecimal.unidad}.`);
      return;
    }

    // 11/12/2026 (dueño, error crítico): justo antes de guardar se lee el stock FRESCO de la base (otra PC pudo
    // sacar lo último). Si algún material no alcanza, no se guarda. El servidor también lo bloquea.
    const idsAlmacen = [...new Set(items.filter((it) => !it.es_externo && it.product_id != null).map((it) => Number(it.product_id)))];
    if (idsAlmacen.length > 0) {
      const { data: frescos, error: errFrescos } = await supabase.from('products').select('id, name, unit, quantity').in('id', idsAlmacen);
      if (!errFrescos && frescos) {
        const faltan: string[] = [];
        for (const p of frescos as any[]) {
          const pide = items.filter((it) => !it.es_externo && Number(it.product_id) === Number(p.id)).reduce((a, it) => a + (Number(it.cantidad) || 0), 0);
          const hay = (Number(p.quantity) || 0) + yaGuardadoEnSalida(Number(p.id));
          if (pide > hay + 0.0001) faltan.push(`• ${p.name}: pides ${numCorto(pide)} ${p.unit || ''}, ${hay > 0 ? `solo hay ${numCorto(hay)}` : 'AGOTADO'}`);
        }
        if (faltan.length > 0) {
          await avisar(`No se puede guardar: no hay stock suficiente.\n\n${faltan.join('\n')}\n\nCorrige la cantidad o quita el material.`);
          return;
        }
      }
    }

    // 10/12/2026 (dueño): «agregué una salida, no la vi en la otra PC, la volví a hacer y salió doble».
    // Antes de guardar una salida NUEVA se busca otra igual (mismo cliente y mismos materiales) de los
    // últimos 15 minutos; si existe, se pregunta. Si no hay internet o falla la consulta, se sigue normal.
    if (!salidaRaiz && items.length > 0) {
      try {
        const desde = new Date(Date.now() - 15 * 60 * 1000).toISOString();
        const { data: recientes } = await supabase
          .from('salidas')
          .select('id, codigo, usuario, created_at, observaciones, items:salida_items(product_id, descripcion, cantidad)')
          .eq('customer_id', Number(customerId))
          .gte('created_at', desde)
          .order('created_at', { ascending: false });
        const firma = (lista: { product_id?: number | null; descripcion?: string; cantidad: number }[]) => lista
          .map((it) => `${it.product_id ?? String(it.descripcion || '').trim().toUpperCase()}:${Number(it.cantidad).toFixed(3)}`)
          .sort().join('|');
        const mia = firma(items);
        const nota = clienteLibre.trim().toUpperCase();
        const igual = ((recientes as any[]) || []).find((s) => firma(s.items || []) === mia
          && (!nota || String(s.observaciones || '').toUpperCase().includes(nota)));
        if (igual) {
          const minutos = Math.max(1, Math.round((Date.now() - new Date(igual.created_at).getTime()) / 60000));
          const seguir = await confirmar(`Ya existe la salida ${igual.codigo}, IGUAL a esta (mismo cliente y mismos materiales), registrada hace ${minutos} minuto${minutos === 1 ? '' : 's'}${igual.usuario ? ` por ${igual.usuario}` : ''}.\n\n¿Seguro que quieres registrar OTRA igual?`);
          if (!seguir) return;
        }
      } catch { /* sin internet: no se puede comprobar, se sigue */ }
    }

    // Los nombres que no están en la lista se guardan como nota (el dueño pidió "al menos como nota"): la base
    // exige un cliente y un bien registrados por ser llaves foráneas, pero el nombre real queda en observaciones.
    const notasLibres: string[] = [];
    if (clienteLibre.trim()) notasLibres.push(`CLIENTE: ${clienteLibre.trim().toUpperCase()}`);
    if (bienLibre.trim()) notasLibres.push(`ATIENDE: ${bienLibre.trim().toUpperCase()}`);
    const obsFinal = [observaciones.trim(), ...notasLibres].filter(Boolean).join(' | ');

    guardandoRef.current = true;
    setGuardando(true);
    try {
      const payload: any = {
        tipo,
        customer_id: Number(customerId),
        bien_id: bienId && bienId !== 'otro' ? Number(bienId) : null,
        direccion: direccion.trim(),
        ubicacion: ubicacion.trim(),
        fecha,
        observaciones: obsFinal,
        usuario: empleadoNombre,
        trabajadores: trabajadoresSeleccionados.map((tid, idx) => ({
          trabajador_id: tid,
          rol: idx === 0 ? 'RESPONSABLE' : 'AYUDANTE',
        })),
        items: items.map((it) => ({
          // id solo va en materiales ya guardados: fn_editar_salida ajusta stock por diferencia.
          id: it.id,
          batch_id: it.batch_id ?? null,
          product_id: it.product_id,
          descripcion: it.descripcion,
          unidad: it.unidad,
          cantidad: it.cantidad,
          costo_unitario: it.costo_unitario,
          es_externo: it.es_externo,
        })),
      };
      if (!salidaRaiz) payload.salida_raiz_id = null;

      let data: any = null;
      if (salidaRaiz) {
        // «Continuar salida» = editar la MISMA salida (mismo código). No crear una copia.
        const { data: dataEdit, error } = await supabase.rpc('fn_editar_salida', {
          p_salida_id: salidaRaiz.id,
          p_datos: payload,
          p_usuario: empleadoNombre || 'Sistema',
        });
        if (error) throw error;
        data = dataEdit;

        // Materiales quitados con la X: devolver al almacén lo pendiente y borrar la fila.
        // Se hace después de editar para que un error no deje la salida a medias.
        const idsActuales = new Set(
          items.map((it) => Number(it.id)).filter((id) => Number.isFinite(id) && id > 0)
        );
        const idsQuitados = (salidaRaiz.items || [])
          .map((it) => Number(it.id))
          .filter((id) => id > 0 && !idsActuales.has(id));
        for (const idQuitado of idsQuitados) {
          const { error: errorQuitar } = await supabase.rpc('fn_quitar_material_salida', {
            p_salida_id: salidaRaiz.id,
            p_item_id: idQuitado,
            p_usuario: empleadoNombre || 'Sistema',
          });
          if (errorQuitar) throw errorQuitar;
        }
      } else {
        const { data: dataNew, error } = await supabase.rpc('fn_registrar_salida', {
          p_datos: payload,
        });
        if (error) throw error;
        data = dataNew;
      }

      // 10/12/2026: herramientas que se llevan. La salida ya está guardada; si esto falla, se avisa sin perderla.
      if (herramientasSalida.length > 0) {
        try {
          await registrarHerramientasSalida(Number(data?.id || salidaRaiz?.id || 0), herramientasSalida);
          setHerramientasSalida([]);
        } catch (errHerr: any) {
          await avisar(`La salida se guardó, pero las herramientas no: ${errHerr?.message || errHerr}. Agrégalas con «Continuar salida».`);
        }
      }

      // Limpiar borrador al guardar con éxito
      try {
        localStorage.removeItem(CLAVE_BORRADOR_SALIDA);
      } catch {}
      setTieneBorrador(false);

      if (continuarConOtra) {
        onSuccess(data);
        if (salidaRaiz) {
          // Al editar no hay «otra salida»: se cierra y se vuelve a la lista ya actualizada.
          await avisar(`Salida ${data?.codigo || salidaRaiz.codigo || ''} actualizada con éxito.`);
          onClose();
          return;
        }
        // No se abre la vista previa: el dueño quiere pasar a la siguiente salida de inmediato.
        await avisar(`Salida ${data?.codigo || ''} guardada. Formulario listo para otra.`);
        reiniciarFormulario();
        return;
      }

      // 194: la salida ya quedó guardada. En vez de cerrar de golpe, se arma el comprobante con lo que el
      // formulario tiene en pantalla y sale la vista previa para elegir impresión, descarga o WhatsApp.
      // El cliente interno no está en el catálogo (activo=false): en el comprobante se muestra el nombre escrito.
      const clienteElegido = clientes.find((c) => String(c.id) === String(customerId))
        || (clienteLibre.trim() && String(customerId) === String(ID_CLIENTE_NOTA)
          ? { id: ID_CLIENTE_NOTA, name: clienteLibre.trim().toUpperCase() }
          : null);
      const bienElegido = bienes.find((b) => String(b.id) === String(bienId));
      const idSalida = Number(data?.id || salidaRaiz?.id || 0);
      const codigoSalida = String(data?.codigo || salidaRaiz?.codigo || '');
      const salidaArmada: Salida = {
        id: idSalida,
        codigo: codigoSalida,
        tipo,
        customer_id: Number(customerId),
        customer: clienteElegido ? {
          id: Number(clienteElegido.id),
          name: String(clienteElegido.name || ''),
          dni: clienteElegido.dni || null,
          ruc: clienteElegido.ruc || null,
          telefono: clienteElegido.telefono || null,
          direccion: clienteElegido.direccion || null,
        } : undefined,
        bien_id: bienId && bienId !== 'otro' ? Number(bienId) : null,
        bien: bienElegido ? {
          id: Number(bienElegido.id),
          nombre: String(bienElegido.nombre || ''),
          tipo: String(bienElegido.tipo || ''),
          direccion: bienElegido.direccion || null,
          ubicacion: bienElegido.ubicacion || null,
        } : undefined,
        direccion,
        ubicacion,
        fecha,
        estado: salidaRaiz?.estado || 'EN_PROCESO',
        salida_raiz_id: salidaRaiz?.salida_raiz_id ?? null,
        salida_raiz_codigo: salidaRaiz?.salida_raiz_codigo ?? null,
        observaciones: obsFinal,
        usuario: empleadoNombre,
        created_at: salidaRaiz?.created_at || new Date().toISOString(),
        trabajadores: trabajadoresSeleccionados.map((tid, idx) => {
          const t = trabajadores.find((x) => String(x.id) === String(tid));
          return {
            id: idx + 1,
            salida_id: idSalida,
            trabajador_id: Number(tid),
            rol: idx === 0 ? 'RESPONSABLE' : 'AYUDANTE',
            trabajador: t ? {
              id: Number(t.id),
              nombre: String(t.nombre || ''),
              cargo: t.cargo || null,
              telefono: t.telefono || null,
              dni: t.dni || null,
            } : undefined,
          };
        }),
        items: items.map((it, idx) => ({
          id: Number(it.id || idx + 1),
          salida_id: idSalida,
          batch_id: it.batch_id ?? null,
          product_id: it.product_id,
          descripcion: it.descripcion,
          unidad: it.unidad,
          cantidad: it.cantidad,
          cantidad_devuelta: Number(
            (salidaRaiz?.items || []).find((x) => Number(x.id) === Number(it.id))?.cantidad_devuelta || 0
          ),
          costo_unitario: it.costo_unitario || 0,
          es_externo: !!it.es_externo,
        })),
      };

      avisar(salidaRaiz
        ? `Salida ${codigoSalida} actualizada con éxito. El stock se ajustó a los cambios.`
        : items.length > 0
          ? `Salida ${codigoSalida} registrada con éxito. Materiales descontados del almacén.`
          : `Salida ${codigoSalida} registrada con éxito (solo herramientas).`);
      onSuccess(data);
      setSalidaParaPrevia(salidaArmada);
    } catch (err: any) {
      console.error('Error registrando salida:', err);
      avisar(err.message || 'Error al guardar la salida');
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  // Atajo global de teclado en el modal: F10 o Ctrl+Enter para Guardar de inmediato.
  // 10/12/2026: llama SIEMPRE a la versión más reciente de guardar (ref). Antes dependía de una lista de
  // campos y un campo nuevo (las herramientas) quedaba con el valor viejo: F10 decía «agrega un material».
  const guardarSalidaRef = useRef(handleGuardarSalida);
  guardarSalidaRef.current = handleGuardarSalida;
  useEffect(() => {
    if (!isOpen) return;
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === 'F10' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        void guardarSalidaRef.current();
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [isOpen]);

  const personalHerramientas = useMemo(() => trabajadoresSeleccionados.map((tid) => {
    const t = trabajadores.find((x) => String(x.id) === String(tid));
    return { id: Number(tid), nombre: String(t?.nombre || 'Técnico') };
  }), [trabajadoresSeleccionados, trabajadores]);

  if (!isOpen) return null;

  const totalUnidades = items.reduce((acc, it) => acc + it.cantidad, 0);
  const totalCosto = items.reduce((acc, it) => acc + it.cantidad * it.costo_unitario, 0);

  return (
    <>
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 font-mono">
      <div
        id="modal-nueva-salida-container"
        className="ventana-sobria bg-[var(--color-surface)] w-full max-w-5xl border-2 border-[var(--color-ink)] flex flex-col max-h-[calc(94dvh/var(--ui-zoom))] sm:max-h-[calc(90dvh/var(--ui-zoom))] overflow-hidden"
      >
        {/* Cabecera SiuMax Sobrio */}
        <div style={{ '--icono': 'var(--color-accent-shadow)' } as React.CSSProperties} className="ventana-cabecera px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="ventana-cabecera__icono">
              <Truck size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="ventana-cabecera__titulo">
                {salidaRaiz ? `Editar Salida (${salidaRaiz.codigo})` : 'Punto de Salida a Obra / Servicio'}
              </h2>
              <p className="ventana-cabecera__subtitulo">
                Registro rápido de materiales y asignación técnica
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tieneBorrador && !salidaRaiz && (
              <span className="hidden sm:inline-block text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 px-2 py-1 font-bold uppercase tracking-wider">
                ✓ Borrador auto-guardado
              </span>
            )}
            {/* 10/12/2026: se quitó «Espera» (guardar y otra) por pedido del dueño: ya no lo usaba. */}
            <button
              id="btn-cerrar-modal-nueva-salida"
              onClick={onClose}
              className="ventana-cerrar"
              title="Cerrar (Escape)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Contenido con Scroll */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 font-mono text-xs space-y-4">
          {/* Fila 1: Cliente, Tipo y Lo que se atiende. 10/12/2026: el dueño pidió el Cliente PRIMERO
              y el Tipo de trabajo segundo; las flechas siguen el orden de la pantalla (flechasEspaciales). */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <TituloCampo htmlFor="buscar-cliente-salida" icono={User} titulo="Cliente" obligatorio ayuda="Para quién es el trabajo" />
              {/* data-permitir-salto-enter: el Enter de este buscador lo atiende la pantalla (como en Caja) y la
                  Regla 9 del teclado no devuelve el foco al campo de origen (flechasEspaciales.ts). */}
              <div data-permitir-salto-enter data-evitar-iman-teclado>
                {/* 190: el dueño eligió «campo normal»: sin icono negro, mismo borde y fondo que los otros campos.
                    La nota queda pegada debajo del campo, dentro del mismo bloque, sin botón ni campo aparte. */}
                <div ref={cajaBuscarClienteRef} className="rounded-none">
                  <input
                    ref={inputBuscarClienteRef}
                    id="buscar-cliente-salida"
                    type="text"
                    value={busquedaCliente}
                    onChange={(e) => {
                      const texto = e.target.value;
                      setBusquedaCliente(texto);
                      if (!texto.trim()) {
                        setClienteLibre(''); // al vaciar el buscador se quita la nota
                        setCustomerId(''); // y el cliente de referencia: si no, el nombre vuelve al recargar
                      }
                      setClienteListaAbierta(true);
                      setIndiceCliente(0);
                    }}
                    // 10/12/2026: con el cliente ya elegido, volver al campo no reabre la lista (quedaba flotando
                    // arriba al bajar con el scroll). Al escribir se abre siempre (onChange).
                    onFocus={() => { if (!customerId) setClienteListaAbierta(true); }}
                    onKeyDown={handleKeyDownBuscarCliente}
                    placeholder="ESCRIBE NOMBRE, DNI O RUC DEL CLIENTE"
                    title="Escribe y elige un cliente, o registra el nombre como nota desde la lista"
                    className="w-full p-2 sm:p-2.5 min-h-[48px] sm:min-h-[44px] border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none"
                    autoComplete="off"
                  />
                  {clienteLibre.trim() && (
                    <div
                      id="nota-cliente-salida"
                      title="Este nombre se guarda como nota en la salida; no crea un cliente en la base"
                      className="w-full px-2 py-1 border-x-2 border-b-2 border-[var(--color-border)] text-[10px] font-black uppercase text-[var(--color-muted)] truncate rounded-none"
                    >
                      NOTA: {clienteLibre.trim().toUpperCase()}
                    </div>
                  )}
                </div>
                {/* Capa flotante: se dibuja en document.body para no empujar el formulario ni que la recorte
                    el scroll del modal. Mantiene los mismos ids, colores y manejo de teclado de siempre. */}
                {clienteListaAbierta && busquedaCliente.trim() && createPortal(
                  <div
                    ref={listaClientesRef}
                    id="resultados-cliente-salida"
                    role="listbox"
                    style={{
                      position: 'fixed',
                      top: posListaCliente.top,
                      left: posListaCliente.left,
                      width: posListaCliente.width,
                      zIndex: 60,
                    }}
                    className="border-2 border-[var(--color-ink)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)] max-h-60 overflow-y-auto"
                  >
                    {clientesFiltrados.map((c, idx) => (
                      <button
                        key={c.id}
                        id={`sugerencia-cliente-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={idx === indiceCliente}
                        onClick={() => elegirCliente(c)}
                        className={`w-full text-left p-2 font-bold uppercase text-xs cursor-pointer rounded-none ${
                          idx === indiceCliente
                            ? 'bg-[var(--color-ink)] text-white'
                            : 'hover:bg-black/5 text-[var(--color-ink)]'
                        }`}
                      >
                        {c.name} {c.dni || c.ruc ? `(${c.dni || c.ruc})` : ''}
                      </button>
                    ))}
                    {/* Opción que registra el nombre escrito como nota, sin crear cliente en la base. */}
                    <button
                      id="sugerencia-cliente-nota"
                      type="button"
                      role="option"
                      aria-selected={indiceCliente === clientesFiltrados.length}
                      onClick={elegirClienteNota}
                      className={`w-full text-left p-2 font-bold uppercase text-xs cursor-pointer rounded-none border-t-2 border-[var(--color-ink)] ${
                        indiceCliente === clientesFiltrados.length
                          ? 'bg-[var(--color-ink)] text-white'
                          : 'bg-[var(--color-bg)] text-[var(--color-ink)] hover:bg-black/5'
                      }`}
                    >
                      + REGISTRAR &ldquo;{busquedaCliente.trim().toUpperCase()}&rdquo; COMO NOTA (CLIENTE NO REGISTRADO)
                    </button>
                  </div>,
                  document.body
                )}
              </div>
            </div>

            <div>
              <TituloCampo htmlFor="select-tipo-salida" icono={Wrench} titulo="Tipo de trabajo" obligatorio ayuda="Servicio u obra" />
              <select
                id="select-tipo-salida"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as TipoSalida)}
                onKeyDown={(e) => handleKeyDownForm(e, 'select-tipo-salida')}
                className="w-full p-2 min-h-[48px] sm:min-h-[44px] border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none"
              >
                <option value="SERVICIO">SERVICIO (MANTENIMIENTO / PUNTUAL)</option>
                <option value="OBRA">OBRA (INSTALACIÓN / PROYECTO)</option>
              </select>
            </div>

            <div>
              <TituloCampo htmlFor="select-bien-salida" icono={Target} titulo="Lo que se atiende" ayuda="Opcional: piscina o equipo" />
              <select
                id="select-bien-salida"
                value={bienId}
                onChange={(e) => {
                  const v = e.target.value;
                  setBienId(v === 'otro' ? 'otro' : v ? Number(v) : '');
                }}
                onKeyDown={(e) => handleKeyDownForm(e, 'select-bien-salida')}
                disabled={!customerId}
                className="w-full p-2 min-h-[44px] sm:min-h-0 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] disabled:opacity-50 rounded-none"
              >
                <option value="">-- GENERAL / NO ESPECÍFICO --</option>
                {bienes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombre} ({b.tipo}){b.estado && b.estado !== 'ACTIVO' ? ` [${b.estado}]` : ''}
                  </option>
                ))}
                <option value="otro">OTRO: escribir el nombre</option>
              </select>
              {bienId === 'otro' && (
                <input
                  id="input-bien-libre-salida"
                  type="text"
                  value={bienLibre}
                  onChange={(e) => setBienLibre(e.target.value)}
                  onKeyDown={(e) => handleKeyDownForm(e, 'input-bien-libre-salida')}
                  placeholder="Nombre de lo que se atiende"
                  title="El nombre se guarda como nota"
                  className="w-full p-2 min-h-[44px] sm:min-h-0 mt-1 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none"
                />
              )}
            </div>
          </div>

          {/* Fila 2: Dirección y Fecha */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <TituloCampo htmlFor="input-direccion-salida" icono={MapPin} titulo="Dirección / lugar de la obra" ayuda="Dónde se hace el trabajo" />
              <input
                id="input-direccion-salida"
                type="text"
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                onKeyDown={(e) => handleKeyDownForm(e, 'input-direccion-salida')}
                placeholder="Ej. Urb. Las Flores Mz. B Lt. 4"
                className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase rounded-none"
              />
            </div>
            <div>
              <TituloCampo htmlFor="input-fecha-salida" icono={Calendar} titulo="Fecha de salida" obligatorio ayuda="Día que sale el material" />
              <input
                id="input-fecha-salida"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                onKeyDown={(e) => handleKeyDownForm(e, 'input-fecha-salida')}
                className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold rounded-none"
                required
              >
              </input>
            </div>
          </div>

          {/* Fila 2b: Empleado responsable (dueño 23/11/2026) */}
          <div>
            <TituloCampo htmlFor="select-empleado-salida" icono={UserCheck} titulo="Empleado responsable" obligatorio ayuda="Quién entrega el material (por defecto, quien ingresó)" />
            <select
              id="select-empleado-salida"
              value={empleadoId}
              onChange={(e) => setEmpleadoId(e.target.value)}
              onKeyDown={(e) => handleKeyDownForm(e, 'select-empleado-salida')}
              required
              className="w-full p-2 min-h-[44px] sm:min-h-0 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase bg-[var(--color-surface)] rounded-none"
            >
              <option value="">-- ELIGE AL EMPLEADO --</option>
              {empleados.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}{e.email ? ` (${e.email})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Fila 3: Trabajadores Asignados */}
          <div>
            <TituloCampo icono={Users} titulo="Personal técnico asignado" obligatorio ayuda="Quiénes van a hacer el trabajo (toca para marcar)" />
            <div className="flex flex-wrap gap-2 p-2 border-2 border-[var(--color-border)] bg-[var(--color-bg)]">
              {trabajadores.length === 0 ? (
                <span className="text-[var(--color-muted)]">No hay trabajadores activos registrados</span>
              ) : (
                trabajadores.map((t) => {
                  const sel = trabajadoresSeleccionados.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTrabajador(t.id)}
                      className={`px-2.5 py-1 text-[11px] font-bold uppercase cursor-pointer border flex items-center gap-1.5 transition-colors rounded-none ${
                        sel
                          ? 'bg-[var(--color-ink)] text-white border-[var(--color-ink)]'
                          : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-border)] hover:border-[var(--color-ink)]'
                      }`}
                    >
                      {sel && <Check size={12} className="text-[var(--color-accent)]" />}
                      <span>{t.nombre}</span>
                      {t.cargo && <span className="text-[9px] opacity-75">({t.cargo})</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Fila 4: REGISTRO RÁPIDO DE MATERIALES (TIPO SUNAT) */}
          <div className="border-2 border-[var(--color-ink)] p-3 bg-[var(--color-bg)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2">
              <div className="flex items-center gap-2">
                <Zap size={16} className="text-[var(--color-accent)]" />
                <span className="font-black uppercase tracking-wide text-[var(--color-ink)] text-[12px] sm:text-[13px]">
                  Materiales que salen
                </span>
                <span className="text-[10px] text-[var(--color-muted)] hidden sm:inline">
                  [Escribe/Escanea › Enter › Cantidad › Enter]
                </span>
              </div>
              <div className="flex items-center gap-3">
                {tieneBorrador && !salidaRaiz && (
                  <button
                    type="button"
                    onClick={limpiarBorrador}
                    title="Borrar borrador guardado y empezar en blanco"
                    className="flex items-center gap-1 text-[10px] text-[var(--color-muted)] hover:text-red-600 font-bold uppercase cursor-pointer"
                  >
                    <RotateCcw size={12} /> Limpiar borrador
                  </button>
                )}
                <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[11px]">
                  <input
                    id="check-material-externo-salida"
                    type="checkbox"
                    checked={esExterno}
                    onChange={(e) => setEsExterno(e.target.checked)}
                    className="w-4 h-4 rounded-none accent-[var(--color-ink)] focus:outline-none focus:ring-4 focus:ring-[var(--color-accent)] focus:ring-offset-1"
                  />
                  <span>Material fuera de almacén</span>
                </label>
              </div>
            </div>

            {esExterno ? (
              /* Entrada de Material Externo */
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center">
                <div className="sm:col-span-2">
                  <input
                    id="input-desc-material-externo"
                    type="text"
                    value={descExterno}
                    onChange={(e) => setDescExterno(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} // Enter: el selector se queda
                    placeholder="Descripción del material o compra directa..."
                    className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] uppercase font-bold outline-none rounded-none bg-[var(--color-surface)]"
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={unidadExterno}
                    onChange={(e) => setUnidadExterno(e.target.value)}
                    placeholder="Unidad (UNID, M, KG)"
                    className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] uppercase font-bold outline-none rounded-none bg-[var(--color-surface)]"
                  />
                </div>
                <div>
                  <input
                    id="input-cant-item-externo"
                    type="number"
                    step="any"
                    value={cantItem}
                    onChange={(e) => setCantItem(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAgregarItem();
                      }
                    }}
                    placeholder="Cantidad"
                    className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] font-bold text-center outline-none rounded-none bg-[var(--color-surface)]"
                  />
                </div>
                <div>
                  <button
                    id="btn-agregar-item-externo"
                    type="button"
                    onClick={handleAgregarItem}
                    className="w-full p-2 bg-[var(--color-ink)] text-white font-black uppercase flex items-center justify-center gap-1 hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer rounded-none"
                  >
                    <Plus size={16} /> Agregar
                  </button>
                </div>
              </div>
            ) : (
              /* Renglón Rápido tipo SUNAT / Pistola de Códigos. En celular el buscador se queda fijo arriba
                  mientras se baja por las sugerencias y los materiales (pedido del dueño 18/11/2026). */
              <div className="space-y-2">
                <div className="sticky top-0 z-10 bg-[var(--color-bg)] py-1 -mx-1 px-1 flex gap-2 items-center">
                  <div className="relative flex-1 min-w-0">
                    <input
                      ref={inputBuscarRef}
                      id="input-buscar-producto-salida"
                      type="text"
                      value={busquedaProd}
                      onChange={(e) => {
                        setBusquedaProd(e.target.value);
                        setProdSeleccionado(null);
                      }}
                      onKeyDown={handleKeyDownBuscador}
                      placeholder="Escribe nombre o escanea código del producto..."
                      className="w-full p-3 sm:p-2.5 min-h-[48px] sm:min-h-0 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] uppercase font-bold pr-8 outline-none rounded-none bg-[var(--color-surface)]"
                      autoComplete="off"
                    />
                    <Search size={16} className="absolute right-2.5 top-3 text-[var(--color-muted)]" />
                  </div>

                  <BotonEscanerCelular
                    id="btn-escaner-salida"
                    variante="compacto"
                    titulo="Escanear código del producto con la cámara"
                    onScan={handleScanCamara}
                  />

                  {/* Dueño 25/11/2026: al elegir un producto (o hacer clic/Tab aquí), seleccionar
                      toda la cantidad para escribir el número siguiente sin borrar a mano. */}
                  <div className="w-20 sm:w-28 shrink-0">
                    <input
                      ref={inputCantRef}
                      id="input-cant-item-salida"
                      type="number"
                      step={presEnBuscador && modoPresBusqueda ? '1' : 'any'}
                      min={presEnBuscador && modoPresBusqueda ? '1' : '0.001'}
                      value={cantItem}
                      onChange={(e) => setCantItem(e.target.value)}
                      onKeyDown={handleKeyDownCant}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      className="w-full p-3 sm:p-2.5 min-h-[48px] sm:min-h-0 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] font-black text-center outline-none rounded-none bg-[var(--color-surface)]"
                      placeholder={presEnBuscador
                        ? (modoPresBusqueda ? `Nº ${presEnBuscador.unidad}` : unidadBaseEnBuscador)
                        : 'Cant.'}
                    />
                  </div>

                  {presEnBuscador && (
                    <button
                      id="btn-unidad-busqueda-salida"
                      type="button"
                      title={`Cambiar entre ${unidadBaseEnBuscador} y ${presEnBuscador.unidad} antes de agregar`}
                      aria-label={`Unidad de la cantidad: ${modoPresBusqueda ? presEnBuscador.unidad : unidadBaseEnBuscador}`}
                      onClick={() => setModoPresBusqueda((v) => !v)}
                      className="px-2 sm:px-3 py-3 sm:py-2.5 min-h-[48px] sm:min-h-0 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] text-[var(--color-ink)] font-black uppercase text-xs cursor-pointer rounded-none shrink-0"
                    >
                      {modoPresBusqueda ? presEnBuscador.unidad : unidadBaseEnBuscador}
                    </button>
                  )}

                  <button
                    id="btn-agregar-material-salida"
                    type="button"
                    onClick={handleAgregarItem}
                    className="px-3 sm:px-4 py-3 sm:py-2.5 min-h-[48px] sm:min-h-0 bg-[var(--color-ink)] text-white font-black uppercase flex items-center gap-1.5 hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer rounded-none shrink-0"
                  >
                    <Plus size={16} /> <span className="hidden sm:inline">Agregar (Enter)</span><span className="sm:hidden">+</span>
                  </button>
                </div>

                {/* Lista flotante de sugerencias con flechas teclado */}
                {prodsFiltrados.length > 0 && !prodSeleccionado && (
                  <div className="border-2 border-[var(--color-ink)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)] max-h-72 overflow-y-auto">
                    {prodsFiltrados.map((p, idx) => {
                      const activo = idx === indiceSugerencia;
                      const pres = presDeProducto(Number(p.id));
                      return (
                        <div
                          key={p.id}
                          id={`sugerencia-salida-${idx}`}
                          onClick={() => seleccionarProducto(p)}
                          className={`p-2 cursor-pointer flex items-center gap-3 transition-colors ${
                            activo
                              ? 'bg-[var(--color-accent)] text-[var(--color-ink)]'
                              : 'hover:bg-[var(--color-bg)]'
                          }`}
                        >
                          {/* Foto referencial como en la Caja */}
                          <FotoMiniatura src={fotoProducto(Number(p.productoId ?? p.id), (p as any).image_path)} tamano="w-14 h-14" nombre={p.name} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-black uppercase leading-tight text-[var(--color-ink)] break-words">
                              {p.name}
                            </p>
                            <p className={`mt-1 text-[11px] font-bold flex flex-wrap items-center gap-2 ${activo ? 'text-[var(--color-ink)]' : 'text-[var(--color-muted)]'}`}>
                              {p.code && (
                                <span className="px-1 py-0.5 bg-black/10 border border-black/20 text-[var(--color-ink)]">{p.code}</span>
                              )}
                              <span>Unidad: {p.unit || 'UNID'} · Costo: S/ {Number((p as any).cost_price || 0).toFixed(2)}</span>
                              {pres && (
                                <span className="px-1 py-0.5 border border-[var(--color-border)] text-[var(--color-ink)]">
                                  1 {pres.unidad} = {pres.factor} {p.unit || 'UND'}
                                </span>
                              )}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-1 text-xs font-black uppercase tracking-wide whitespace-nowrap border ${
                              p.quantity <= 0
                                ? 'text-[var(--color-error)] border-[var(--color-error)] bg-[var(--color-surface)]'
                                : 'text-[var(--color-ink)] border-[var(--color-border)] bg-[var(--color-surface)]'
                            }`}
                          >
                            {p.quantity <= 0 ? 'Agotado' : `Stock: ${p.quantity} ${p.unit || ''}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {prodSeleccionado && (
                  <div className="p-1.5 bg-[var(--color-accent-bg)] border border-[var(--color-accent)] flex justify-between items-center gap-2 text-xs font-bold">
                    <span className="text-[var(--color-ink)] flex items-center gap-2 min-w-0">
                      <FotoMiniatura src={fotoProducto(prodSeleccionado.productoId ?? prodSeleccionado.id, prodSeleccionado.image_path)} tamano="w-10 h-10" nombre={prodSeleccionado.name} />
                      <span>✓ Seleccionado: <strong className="uppercase">{prodSeleccionado.name}</strong> (Stock: {prodSeleccionado.quantity} {prodSeleccionado.unit})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setProdSeleccionado(null);
                        setBusquedaProd('');
                        inputBuscarRef.current?.focus();
                      }}
                      className="text-[10px] text-red-600 underline cursor-pointer"
                    >
                      Cambiar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TABLA DE MATERIALES AGREGADOS CON EDICIÓN DIRECTA */}
            {items.length > 0 ? (
              <div className="border-2 border-[var(--color-ink)] bg-[var(--color-surface)] overflow-x-auto">
                {/* data-tabla-campos: cantidades que se escriben; las flechas se mueven entre ellas (flechasEspaciales) */}
                <table data-tabla-campos className="w-full text-left text-xs font-mono">
                  <thead className="bg-[var(--color-ink)] text-white text-[10px] font-black uppercase tracking-widest">
                    <tr>
                      <th className="p-2 w-10 text-center">#</th>
                      <th className="p-2 w-14 text-center">Foto</th>
                      <th className="p-2">Material / Repuesto</th>
                      <th className="p-2 w-20 text-center">Unidad</th>
                      <th className="p-2 w-36 text-center">Cantidad</th>
                      <th className="p-2 w-24 text-right">Costo Unit.</th>
                      <th className="p-2 w-28 text-right">Subtotal</th>
                      <th className="p-2 w-12 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {items.map((it, idx) => (
                      <tr key={idx} className="hover:bg-black/5">
                        <td className="p-2 text-center font-bold text-[var(--color-muted)]">
                          {idx + 1}
                        </td>
                        <td className="p-1.5">
                          <div className="flex justify-center">
                            <FotoMiniatura
                              src={it.es_externo ? '' : fotoProducto(it.product_id, productos.find((p) => p.id === it.product_id)?.image_path)}
                              tamano="w-10 h-10"
                              nombre={it.descripcion}
                            />
                          </div>
                        </td>
                        <td className="p-2 text-sm font-black uppercase leading-tight">
                          {it.descripcion}
                          {it.es_externo && (
                            <span className="ml-2 text-[9px] bg-amber-100 text-amber-800 px-1 py-0.5 border border-amber-300">
                              EXTERNO
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-center font-bold">
                          {presDeItem(it) ? (
                            <button
                              id={`btn-unidad-item-${claveItem(it, idx)}`}
                              type="button"
                              onClick={() => handleToggleUnidad(idx)}
                              title={`Cambiar entre ${it.unidad} y ${presDeItem(it)!.unidad} (por unidad solo enteros)`}
                              className={`px-1.5 py-1 border font-black rounded-none cursor-pointer whitespace-nowrap ${
                                it.modoPres
                                  ? 'border-[var(--color-ink)] bg-[var(--color-surface)] text-[var(--color-ink)]'
                                  : 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-ink)]'
                              }`}
                            >
                              <UnidadMaterial unidad={unidadVisible(it)} />
                              <span className="ml-0.5 text-[9px]">⇄</span>
                            </button>
                          ) : (
                            <UnidadMaterial unidad={it.unidad} />
                          )}
                        </td>
                        <td className="p-2">
                          {/* Edición directa en la fila (se puede borrar y escribir + botones -/+) */}
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handlePasoCantidad(idx, -1)}
                              title={`Restar 1 ${unidadVisible(it)}`}
                              className="w-6 h-6 flex items-center justify-center border border-[var(--color-border)] hover:bg-[var(--color-ink)] hover:text-white font-mono font-bold cursor-pointer rounded-none"
                            >
                              -
                            </button>
                            <input
                              id={`input-cantidad-item-${claveItem(it, idx)}`}
                              type="number"
                              step={it.modoPres ? '1' : 'any'}
                              min={it.modoPres ? '1' : '0.001'}
                              value={cantidadEditando[claveItem(it, idx)] ?? String(cantidadVisible(it))}
                              onFocus={(e) => {
                                cantidadAlEntrar.current[claveItem(it, idx)] = cantidadVisible(it);
                                // Dueño 25/11/2026: al entrar en la cantidad de la fila, seleccionar todo
                                // para reemplazar el número escribiendo directo (regla del teclado SiuMax).
                                e.currentTarget.select();
                              }}
                              onClick={(e) => e.currentTarget.select()}
                              onChange={(e) => {
                                const texto = e.target.value;
                                setCantidadEditando((m) => ({ ...m, [claveItem(it, idx)]: texto }));
                                const valor = parseFloat(texto);
                                if (!isNaN(valor) && valor > 0) handleModificarCantidad(idx, valor);
                              }}
                              onBlur={(e) => {
                                const clave = claveItem(it, idx);
                                confirmarCantidadFila(clave, idx, e.currentTarget.value);
                                setCantidadEditando((m) => {
                                  const copia = { ...m };
                                  delete copia[clave];
                                  return copia;
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                              }}
                              className="w-16 p-1 text-center font-black border border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none rounded-none bg-[var(--color-surface)]"
                            />
                            <button
                              type="button"
                              onClick={() => handlePasoCantidad(idx, 1)}
                              title={`Sumar 1 ${unidadVisible(it)}`}
                              className="w-6 h-6 flex items-center justify-center border border-[var(--color-border)] hover:bg-[var(--color-ink)] hover:text-white font-mono font-bold cursor-pointer rounded-none"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="p-2 text-right">S/ {it.costo_unitario.toFixed(2)}</td>
                        <td className="p-2 text-right font-black">
                          S/ {(it.cantidad * it.costo_unitario).toFixed(2)}
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleEliminarItem(idx)}
                            title="Quitar material"
                            className="text-red-600 hover:text-red-800 cursor-pointer p-1"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Fila de Totales */}
                  <tfoot className="bg-[var(--color-bg)] border-t-2 border-[var(--color-ink)] font-black">
                    <tr>
                      <td colSpan={4} className="p-2 text-[var(--color-ink)] uppercase">
                        TOTAL: {items.length} tipo(s) de material
                      </td>
                      <td className="p-2 text-center font-black">
                        {totalUnidades} unid.
                      </td>
                      <td className="p-2 text-right text-[var(--color-muted)]">Valorizado:</td>
                      <td className="p-2 text-right font-black text-sm">
                        S/ {totalCosto.toFixed(2)}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="p-6 text-center border-2 border-dashed border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)]">
                <p className="font-bold uppercase text-xs">Aún no hay materiales agregados en esta salida</p>
                <p className="text-[10px] mt-1">Escribe arriba el nombre o pasa la lectora de código de barras y presiona Enter.</p>
              </div>
            )}
          </div>

          {/* 10/12/2026: herramientas que se llevan (antes se prestaban desde Inventario › Herramientas). */}
          <BloqueHerramientasSalida abierto={isOpen} elegidas={herramientasSalida} onCambiar={setHerramientasSalida} personal={personalHerramientas} />

          {/* Fila 5: Observaciones */}
          <div>
            <TituloCampo htmlFor="input-observaciones-salida" icono={FileText} titulo="Observaciones" ayuda="Instrucciones para el técnico (opcional)" />
            <input
              id="input-observaciones-salida"
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Ej. Llevar escalera de 4 metros, coordinar con conserje..."
              className="w-full p-2 border-2 border-[var(--color-border)] focus:border-[var(--color-ink)] outline-none font-bold uppercase rounded-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="bg-[var(--color-bg)] p-3 sm:p-4 border-t-2 border-[var(--color-ink)] flex flex-wrap justify-between items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-[var(--color-muted)]">
            {items.length} material(es) listo(s) · {totalUnidades} unidad(es) en total
          </span>
          <div className="flex gap-2">
            <button
              id="btn-guardar-salida"
              type="button"
              disabled={guardando}
              onClick={() => handleGuardarSalida()}
              title="Guardar salida de inmediato (F10 o Ctrl+Enter)"
              className="px-6 py-2 bg-[var(--color-ink)] text-white font-black uppercase tracking-wider hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] cursor-pointer shadow-[3px_3px_0_0_var(--color-ink)] active:translate-x-0.5 active:translate-y-0.5 rounded-none"
            >
              {guardando ? 'Guardando...' : salidaRaiz ? 'Guardar cambios (F10)' : 'Confirmar Salida (F10)'}
            </button>
          </div>
        </div>
      </div>
    </div>
    {salidaParaPrevia && (
      <VistaPreviaSalida
        salida={salidaParaPrevia}
        empresa={empresa}
        onCerrar={() => { setSalidaParaPrevia(null); onClose(); }}
      />
    )}
    </>
  );
};

