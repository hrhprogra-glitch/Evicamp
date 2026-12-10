// Los 7 tipos de negocio de SiuMax Nego (visión en siumax/TIPOS-DE-NEGOCIO.md, listas aprobadas por el dueño el 12/11/2026).
// Se construyen como 4 partes: Comercio · Talleres y servicios · Restaurantes · Agenda y reservas (citas, membresías,
// alquileres y hospedaje usan el mismo calendario). Un negocio puede elegir varios tipos (Ajustes → Tipo de negocio).
// `disponible`: ya tiene sus secciones en Nego; los demás salen como "Próximamente" y no se pueden elegir.
// Abajo: los tipos guardados del negocio (recordados en el navegador para que el menú salga al instante) y qué
// secciones del menú son de cada tipo (paso 3b, 12/11/2026).
import { useSyncExternalStore } from 'react';
import { supabase } from '../db/supabase';

export type IdTipoNegocio = 'comercio' | 'restaurantes' | 'servicios' | 'citas' | 'membresias' | 'alquileres' | 'hospedaje';

export interface TipoNegocio {
  id: IdTipoNegocio;
  numero: number;
  nombre: string;
  queHace: string;
  negocios: string[];
  parte: string;          // de las 4 partes que se construyen
  disponible: boolean;
  nota?: string;          // aviso cuando todavía no se puede elegir
}

export const TIPOS_NEGOCIO: TipoNegocio[] = [
  {
    id: 'comercio', numero: 1, nombre: 'Comercio', parte: 'Comercio', disponible: true,
    queHace: 'Compra mercadería y la vende.',
    negocios: [
      'Bodega, minimarket, abarrotes, market, puesto de mercado',
      'Panadería, pastelería en mostrador, licorería, distribuidora de bebidas, frutería, carnicería, pollería en crudo',
      'Farmacia, botica, perfumería, cosméticos, naturista',
      'Ferretería, materiales de construcción, pinturas, eléctricos, gasfitería, vidriería',
      'Librería, bazar, juguetería, regalos, celulares y accesorios, ropa, zapatería, mascotas, agropecuaria, repuestos de autos y motos',
      'Venta a empresas: mayoristas, distribuidoras y cualquiera que venda con RUC, cotizaciones, factura y crédito',
    ],
  },
  {
    id: 'restaurantes', numero: 2, nombre: 'Restaurantes', parte: 'Restaurantes', disponible: false,
    queHace: 'Prepara y sirve comida: mesas, comandas a cocina, carta y recetas.',
    negocios: [
      'Restaurante, menú del día, pollería, chifa, cevichería, pizzería, hamburguesería, parrilla',
      'Cafetería, juguería, heladería, panadería con mesas',
      'Bar, karaoke, discoteca',
      'Comida para llevar o delivery, food truck, cocina solo para delivery',
    ],
  },
  {
    id: 'servicios', numero: 3, nombre: 'Talleres y servicios', parte: 'Talleres y servicios', disponible: true,
    queHace: 'Recibe algo o sale a trabajar y lo entrega; la orden pasa por estados (recibido → en proceso → listo → entregado).',
    negocios: [
      'Taller mecánico, mototaller, llantería, lavado de autos',
      'Servicio técnico de celulares, computadoras y electrodomésticos',
      'Lavandería, sastrería y costura, zapatería de reparación, relojería',
      'Imprenta, gráfica, carpintería y metalmecánica a pedido, óptica',
      'Trabajo de campo: mantenimiento de riego y piscinas, instalaciones (materiales a la obra, herramientas que vuelven, vehículos con SOAT, cobro por período)',
    ],
  },
  {
    id: 'citas', numero: 4, nombre: 'Servicios con citas', parte: 'Agenda y reservas', disponible: false,
    queHace: 'Atiende a una persona a una hora: agenda con horarios y profesional asignado.',
    negocios: [
      'Peluquería, barbería, salón de belleza, uñas, spa, masajes',
      'Consultorio médico, dental, psicología, nutrición, fisioterapia',
      'Veterinaria (consultas), estudio de tatuajes, estudio de fotografía',
      'Abogados, contadores y otros asesores',
    ],
  },
  {
    id: 'membresias', numero: 5, nombre: 'Membresías y mensualidades', parte: 'Agenda y reservas', disponible: false,
    queHace: 'Cobra cada mes: alumnos o socios, pagos mensuales, vencimientos y asistencia.',
    negocios: [
      'Gimnasio, crossfit, artes marciales, piscina',
      'Academias de danza, música, idiomas o preuniversitarias, escuela de fútbol',
      'Nido, colegio pequeño (pensiones), talleres de vacaciones',
      'Cochera mensual, internet o cable de barrio, asociaciones y clubes',
    ],
  },
  {
    id: 'alquileres', numero: 6, nombre: 'Alquileres por tiempo', parte: 'Agenda y reservas', disponible: false,
    queHace: 'Alquila algo por horas o días: disponibilidad, reservas, devolución y garantía.',
    negocios: [
      'Canchas de fútbol o vóley, billar, consolas de videojuegos',
      'Alquiler de herramientas, maquinaria y andamios',
      'Trajes, vestidos y disfraces; sillas, mesas y toldos para eventos',
      'Bicicletas, motos y autos; salones de eventos; cochera por hora',
    ],
  },
  {
    id: 'hospedaje', numero: 7, nombre: 'Hospedaje', parte: 'Agenda y reservas', disponible: false,
    queHace: 'La gente duerme ahí: habitaciones, entrada y salida, noches y huéspedes.',
    negocios: [
      'Hotel, hostal, hospedaje, albergue',
      'Casa de playa o de campo, departamentos por día',
      'Glamping, camping, bungalows',
    ],
  },
];

// Convierte el valor guardado en empresa_config.tipos_negocio a una lista válida. NO decide el tipo:
// devuelve [] si el valor viene vacío, nulo o en un formato que no entendemos (17/11/2026).
const parsearTiposNegocio = (valor: unknown): IdTipoNegocio[] => {
  const ids = new Set(TIPOS_NEGOCIO.map((t) => t.id));
  return Array.isArray(valor) ? valor.filter((v): v is IdTipoNegocio => ids.has(v as IdTipoNegocio)) : [];
};

// Para quien necesita un tipo por defecto (primer arranque, sin nada guardado en el navegador): Comercio,
// como siempre. OJO: no usar esto al releer la base, porque pisaba la elección del dueño (Servicios).
export const leerTiposNegocio = (valor: unknown): IdTipoNegocio[] => {
  const lista = parsearTiposNegocio(valor);
  return lista.length ? lista : ['comercio'];
};

// ---------------------------------------------------------------------------------------------------
// Tipos del negocio abierto. Se leen de empresa_config al entrar (si la columna todavía no existe en esa base,
// por ejemplo un negocio al que aún no se le aplicó el SQL, queda Comercio) y se recuerdan en el navegador.
const CLAVE = 'nego_tipos_negocio';
const leerGuardados = (): IdTipoNegocio[] => {
  try { return leerTiposNegocio(JSON.parse(localStorage.getItem(CLAVE) || 'null')); } catch { return ['comercio']; }
};
let actuales: IdTipoNegocio[] = leerGuardados();
const oyentes = new Set<() => void>();

export const tiposActuales = () => actuales;

export const fijarTiposNegocio = (lista: IdTipoNegocio[]) => {
  const nueva = leerTiposNegocio(lista);
  if (nueva.join() === actuales.join()) return;
  actuales = nueva;
  try { localStorage.setItem(CLAVE, JSON.stringify(nueva)); } catch { /* sin almacenamiento */ }
  oyentes.forEach((f) => f());
};

export const cargarTiposNegocio = async () => {
  try {
    const { data, error } = await supabase.from('empresa_config').select('tipos_negocio').order('id').limit(1).maybeSingle();
    if (error) return; // sin la columna o sin internet: se queda con lo recordado
    const delServidor = parsearTiposNegocio(data?.tipos_negocio);
    // Si la base devuelve vacío, nulo o algo que no entendemos, NO cambiamos nada: conservamos la elección
    // guardada en el navegador. Antes caía a Comercio y cada minuto (o al volver a la pestaña) pisaba Servicios.
    if (!delServidor.length) return;
    fijarTiposNegocio(delServidor);
  } catch { /* sin internet */ }
};

export const useTiposNegocio = () => useSyncExternalStore(
  (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
  () => actuales,
);

// Secciones del menú que son de un tipo. Las que no están aquí son de todos (Clientes, Inventario, Conteos,
// Proveedores, Utilidades, Ajustes). Un negocio solo de servicios NO ve Caja ni Finanzas (decidido 12/11/2026).
const SECCIONES_DE_TIPO: Record<string, IdTipoNegocio[]> = {
  pos: ['comercio'],
  // 10/12/2026: servicios también ve Finanzas, pero solo con la pestaña PAGOS (sin caja). Ver FinanzasSeccion.
  finanzas: ['comercio', 'servicios'],
  agenda: ['servicios'],
  salidas: ['servicios'],
  contratos: ['servicios'],
  taller: ['servicios'],
  encargos: ['comercio', 'servicios'], // Cotizaciones (los dos) + Pedidos (solo Comercio); antes en Clientes
};

export const seccionDelNegocio = (seccion: string, tipos: IdTipoNegocio[] = actuales) => {
  const de = SECCIONES_DE_TIPO[seccion];
  return !de || de.some((t) => tipos.includes(t));
};
