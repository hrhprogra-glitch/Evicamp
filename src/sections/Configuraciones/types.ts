// src/sections/Configuraciones/types.ts

export interface PermisosUsuario {
  // CAJA
  caja_realizar_ventas: boolean;
  caja_abrir_cerrar_turno: boolean;
  caja_ingresos_egresos: boolean;
  caja_ver_fiados: boolean;
  caja_cobrar_deudas: boolean;
  // Fase 1.4: cambiar el precio de un producto al cobrar; sin él, la Caja pide la clave del administrador
  caja_cambiar_precio: boolean;

  // ALMACÉN
  almacen_ver_stock: boolean;
  almacen_ingresar_lotes: boolean;
  almacen_crear_editar_productos: boolean;
  almacen_eliminar_productos: boolean;
  almacen_modificar_precios: boolean;
  almacen_gestionar_proveedores: boolean;
  almacen_registrar_mermas: boolean;
  // Solo Inventario > Compras: recibir pedidos y devolver lo que uno recibió (sin costos ni editar)
  compras_recibir: boolean;
  // Solo Inventario > Compras: enviar por WhatsApp, descargar PDF e imprimir los pedidos (sin precios)
  compras_enviar: boolean;
  // Conteos > Nuevo ajuste > Conté lo que hay: a ciegas (sin ver el stock); lo que falta o sobra queda en Conteos
  inventario_contar: boolean;

  // REPORTES
  reportes_ver_historial_ventas: boolean;
  reportes_anular_ventas: boolean;
  reportes_ver_globales: boolean;

  // GERENCIA
  gerencia_ver_utilidades: boolean;
  gerencia_gestionar_usuarios: boolean;
  gerencia_configuracion_sistema: boolean;

  // SISTEMA
  sistema_acceso_total: boolean;

  // TALLERES Y SERVICIOS (SiuMax Nego, paso 3b, 12/11/2026; mismas claves que SiuMax Servic). Opcionales: los
  // empleados guardados antes no las tienen. Solo se ven en Usuarios si el negocio eligió "Talleres y servicios".
  clientes_ver?: boolean;
  clientes_editar?: boolean;      // crear, editar, desactivar y lo que se atiende
  trabajadores_ver?: boolean;
  trabajadores_editar?: boolean;
  salidas_ver?: boolean;
  salidas_crear?: boolean;
  salidas_editar?: boolean;
  herramientas_ver?: boolean;
  herramientas_crear?: boolean;
  herramientas_editar?: boolean;
  agenda_ver?: boolean;
  agenda_crear?: boolean;
  agenda_editar?: boolean;
  contratos_ver?: boolean;
  contratos_crear?: boolean;
  contratos_editar?: boolean;
  cobros_ver?: boolean;           // cotizaciones de servicios
  cobros_crear?: boolean;
  cobros_editar?: boolean;
  taller_ver?: boolean;
  taller_crear?: boolean;
  taller_editar?: boolean;
  // RESTRICCIONES (10/12/2026): ocultan partes AUNQUE el usuario tenga acceso total. Solo pantalla (no el servidor).
  ocultar_encargos?: boolean;   // no ve la sección Encargos
  ocultar_ganancias?: boolean;  // en Utilidades no ve Productos (ganancias, gráficos, detalle); sí Análisis de salidas e Imprimir
}

export interface Empleado {
  id: string; // Puede ser el UUID de Supabase Auth
  nombre: string;
  email: string;
  rol: string; // Ej: 'Administrador', 'Cajero', 'Almacenero'
  estado: 'ACTIVO' | 'INACTIVO';
  permisos: PermisosUsuario;
}

export interface DatosEmpresa {
  id?: number;
  nombre_empresa: string;
  ruc: string;
  logo_url: string;
  direccion?: string;
  telefono?: string;
}