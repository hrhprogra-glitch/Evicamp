import React, { useEffect, useState, useRef } from 'react';
import { Menu } from 'lucide-react';
import { Login } from './sections/Login';
import { SideBar, atajosSesiones, MENU_SECCIONES } from './layout/SideBar';
import { validarSesion, type EmpleadoSesion } from './utils/sesion';
import { puedeVerSeccion } from './utils/permisos';
import { cargarTiposNegocio, tiposActuales, useTiposNegocio } from './utils/tiposNegocio';
import { Salidas } from './sections/Salidas'; // Talleres y servicios (SiuMax Nego, paso 3e; de SiuMax Servic)
import { Agenda } from './sections/Agenda'; // paso 3f, de SiuMax Servic
import { Taller } from './sections/Taller'; // paso 3f, de SiuMax Servic
import { Contratos } from './sections/Contratos'; // paso 3g, de SiuMax Servic
import { Encargos } from './sections/Encargos'; // Cotizaciones (paso 3h) + Pedidos, 12/11/2026
import { SesionProvider } from './utils/SesionProvider';

// Importación de Módulos (Secciones)
import { Inventario } from './sections/Inventario';
import { Conteos } from './sections/Conteos';
import { Proveedores } from './sections/Proveedores';
import { POS } from './sections/Punto-de-venta';
import { Clientes } from './sections/Clientes'; // sección Clientes (antes Créditos): pestañas Clientes y Créditos
import { FinanzasSeccion } from './sections/Finanzas/FinanzasSeccion'; // Caja + Pagos (10/12/2026)
import { Utilidades } from './sections/Utilidades';
import Configuraciones from './sections/Configuraciones';
import { TiendaWeb } from './sections/TiendaWeb';
import { aplicarTamanoInterfaz, leerTamanoInterfaz } from './utils/tamanoInterfaz';
import { leerTema } from './utils/tema';
import { AlertaYape } from './layout/AlertaYape';
import { AlarmaPagos } from './layout/AlarmaPagos';
import { AvisoSuscripcion } from './layout/AvisoSuscripcion';
import { BarraConexion } from './layout/BarraConexion';
import { precargarParaSinInternet } from './utils/precargaSinInternet';
import { programarRestauracionFoco } from './utils/navegacionSesion';
import { hayVentanaAbierta, ventanaSuperior, enfocablesDe, recordarSeleccionEnVentanas } from './utils/ventanas';
import { activarFlechasEspaciales } from './utils/flechasEspaciales';

// Nombre visible de cada sesión en la barra superior de celular/tablet
const NOMBRES_SESIONES: Record<string, string> = {
  pos: 'Caja',
  clientes: 'Clientes',
  inventario: 'Inventario',
  conteos: 'Conteos',
  finanzas: 'Finanzas',
  utilidades: 'Utilidades',
  configuracion: 'Ajustes',
  proveedores: 'Proveedores',
  tienda_web: 'Tienda Web',
  // Talleres y servicios (SiuMax Nego, paso 3b)
  agenda: 'Agenda',
  salidas: 'Salidas',
  contratos: 'Contratos',
  taller: 'Taller',
  encargos: 'Encargos',
};

// Primera sección que el empleado puede ver con el tipo de negocio elegido (Caja si es Comercio, como siempre)
const seccionInicial = (permisos: EmpleadoSesion['permisos'] | undefined) => {
  if (puedeVerSeccion(permisos, 'pos')) return 'pos';
  const todas = MENU_SECCIONES.flatMap((g) => g.items.map((i) => i.id));
  return todas.find((id) => puedeVerSeccion(permisos, id)) || 'configuracion';
};

// Cada cuánto se vuelve a leer el estado y los permisos del empleado desde la base
const REVALIDAR_CADA_MS = 60_000;

export const App: React.FC = () => {
  // Empleado de la sesión actual (con permisos leídos de la base, nunca del navegador)
  const [empleado, setEmpleado] = useState<EmpleadoSesion | null>(null);

  // Detección de ruta pública para la Tienda Web (PC y Celular)
  const [modoTiendaWeb, setModoTiendaWeb] = useState(() => {
    if (typeof window === 'undefined') return false;
    const hash = window.location.hash.toLowerCase();
    const path = window.location.pathname.toLowerCase();
    const search = window.location.search.toLowerCase();
    return hash.includes('tienda') || hash.includes('catalogo') || path.includes('/tienda') || path.includes('/catalogo') || search.includes('tienda=') || search.includes('catalogo=');
  });

  useEffect(() => {
    const checkRuta = () => {
      const hash = window.location.hash.toLowerCase();
      const path = window.location.pathname.toLowerCase();
      const search = window.location.search.toLowerCase();
      setModoTiendaWeb(hash.includes('tienda') || hash.includes('catalogo') || path.includes('/tienda') || path.includes('/catalogo') || search.includes('tienda=') || search.includes('catalogo='));
    };
    window.addEventListener('hashchange', checkRuta);
    window.addEventListener('popstate', checkRuta);
    return () => {
      window.removeEventListener('hashchange', checkRuta);
      window.removeEventListener('popstate', checkRuta);
    };
  }, []);

  const [isLoading, setIsLoading] = useState(true);
  // Al recargar, volver a la sesión que estaba abierta (antes siempre se empezaba en 'pos' y se sobrescribía
  // "evicamp_last_view"). Si ya no es válida, más abajo se corrige a la primera permitida.
  const [currentView, setCurrentView] = useState<string>(() => {
    try { return localStorage.getItem('evicamp_last_view') || 'pos'; } catch { return 'pos'; }
  });
  const [navState, setNavState] = useState<any>(null);
  useTiposNegocio(); // al cambiar el tipo de negocio en Ajustes se vuelve a dibujar (menú, atajos, sección abierta)
  const currentViewRef = useRef(currentView);
  useEffect(() => {
    // La sesión REALMENTE visible: si el empleado no puede verla (o no es de su tipo de negocio), App muestra
    // 'seccionInicial'. El sidebar recibe esa corrección vía `vista`, pero el atajo de Tab y la restauración
    // de foco leían `currentViewRef` sin corregir: buscaban `sidebar-btn-pos`, no lo encontraban y el selector
    // terminaba en el PRIMER botón del menú (17/11/2026). Ahora los dos usan la misma sesión.
    const visible = empleado && !puedeVerSeccion(empleado.permisos, currentView)
      ? seccionInicial(empleado.permisos)
      : currentView;
    currentViewRef.current = visible;
    try { localStorage.setItem('evicamp_last_view', visible); } catch { /* sin almacenamiento */ }
  }, [currentView, empleado]);
  // El menú lateral guarda su estado en localStorage.
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    const guardado = localStorage.getItem('evicamp_sidebar_open');
    return guardado === 'true';
  });

  const toggleSidebar = () => {
    setIsSidebarOpen((abierto) => {
      const nuevo = !abierto;
      localStorage.setItem('evicamp_sidebar_open', String(nuevo));
      return nuevo;
    });
  };

  const handleCloseSidebar = () => {
    const sidebar = document.getElementById('evicamp-sidebar');
    sidebar?.setAttribute('data-sidebar-open', 'false');
    setIsSidebarOpen(false);
    localStorage.setItem('evicamp_sidebar_open', 'false');
    programarRestauracionFoco(currentViewRef.current);
  };

  // Al cerrar cualquier ventana, el selector vuelve a lo que estaba seleccionado (src/utils/ventanas.ts)
  useEffect(() => recordarSeleccionEnVentanas(() => programarRestauracionFoco(currentViewRef.current)), []);
  // Flechas de respaldo: si una flecha no hizo nada, el selector pasa al botón o campo más cercano (src/utils/flechasEspaciales.ts)
  useEffect(() => activarFlechasEspaciales(), []);

  // Al entrar de nuevo a la ventana del navegador o al hacer clic fuera: asegurar que el selector no se pierda
  useEffect(() => {
    const handleWindowFocus = () => {
      setTimeout(() => {
        if (!hayVentanaAbierta() && (!document.activeElement || document.activeElement === document.body)) {
          programarRestauracionFoco(currentViewRef.current);
        }
      }, 60);
    };

    const handleGlobalClick = (e: MouseEvent) => {
      // Tocar/deslizar los resultados de Caja en el celular guarda el teclado (18/11/2026): el imán general
      // de la App no debe devolver el foco al buscador y volver a abrirlo.
      if ((e.target as HTMLElement | null)?.closest?.('[data-evitar-iman-teclado]')) return;
      setTimeout(() => {
        if (!hayVentanaAbierta() && (!document.activeElement || document.activeElement === document.body)) {
          programarRestauracionFoco(currentViewRef.current);
        }
      }, 60);
    };

    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('click', handleGlobalClick);
    return () => {
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('click', handleGlobalClick);
    };
  }, []);

  // Atajo global: Tab para alternar el menú lateral con prioridad absoluta
  useEffect(() => {
    const handleGlobalTab = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        // Con una ventana abierta (cualquiera: modal, aviso, balanza...) Tab NO abre el menú: lo maneja la
        // ventana. Red de seguridad: si después del Tab el selector quedó fuera de la ventana de arriba,
        // vuelve a ella (al primer elemento, o al último con Shift+Tab).
        if (hayVentanaAbierta()) {
          const haciaAtras = e.shiftKey;
          setTimeout(() => {
            const ventana = ventanaSuperior();
            const activo = document.activeElement;
            if (!ventana || (activo && activo !== document.body && ventana.contains(activo))) return;
            const enfocables = enfocablesDe(ventana);
            (haciaAtras ? enfocables[enfocables.length - 1] : enfocables[0])?.focus();
          }, 0);
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        const sidebar = document.getElementById('evicamp-sidebar');
        const estaAbierto = isSidebarOpen || sidebar?.getAttribute('data-sidebar-open') === 'true';

        if (estaAbierto) {
          // Si está abierto, Tab lo CIERRA y devuelve el foco al elemento principal de la sesión
          sidebar?.setAttribute('data-sidebar-open', 'false');
          setIsSidebarOpen(false);
          localStorage.setItem('evicamp_sidebar_open', 'false');

          programarRestauracionFoco(currentViewRef.current);
        } else {
          // Si está cerrado, Tab lo ABRE y enfoca de inmediato el botón activo en el sidebar
          sidebar?.setAttribute('data-sidebar-open', 'true');
          setIsSidebarOpen(true);
          localStorage.setItem('evicamp_sidebar_open', 'true');

          const activeView = currentViewRef.current || 'pos';
          const enfocar = () => {
            const activeBtn = document.getElementById(`sidebar-btn-${activeView}`) as HTMLElement | null;
            if (activeBtn) {
              activeBtn.focus();
            } else {
              const first = sidebar?.querySelector('button:not([disabled])') as HTMLElement | null;
              if (first) first.focus();
              else sidebar?.focus();
            }
          };

          enfocar();
          setTimeout(enfocar, 25);
          setTimeout(enfocar, 70);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalTab, { capture: true });
    return () => window.removeEventListener('keydown', handleGlobalTab, { capture: true });
  }, [isSidebarOpen]);

  // Atajo global: Alt (o Alt Gr) + 1…9 y 0 entra directo a cada sesión del menú (según el tipo de negocio)
  const permisosRef = useRef(empleado?.permisos);
  useEffect(() => {
    permisosRef.current = empleado?.permisos;
  }, [empleado]);

  useEffect(() => {
    const handleAtajoSesion = (e: KeyboardEvent) => {
      // Alt Gr en Windows llega como Ctrl + Alt (o como el modificador "AltGraph")
      const esAltGr = e.getModifierState('AltGraph') || (e.ctrlKey && e.altKey);
      const esAlt = e.altKey && !e.ctrlKey;
      if (!(esAlt || esAltGr) || e.shiftKey || e.metaKey) return;
      // e.code es la tecla física: acepta los números de arriba y los del teclado numérico
      const match = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
      if (!match) return;
      const view = atajosSesiones(tiposActuales())[(Number(match[1]) + 9) % 10]; // 1…9 y el 0 = décima
      if (!view) return;
      // Respetar modales abiertos
      if (document.querySelector('[role="dialog"]') || document.querySelector('.fixed.inset-0.z-50')) return;
      if (!permisosRef.current || !puedeVerSeccion(permisosRef.current, view)) return;

      e.preventDefault();
      e.stopPropagation();

      setCurrentView(view);
      const sidebar = document.getElementById('evicamp-sidebar');
      sidebar?.setAttribute('data-sidebar-open', 'false');
      setIsSidebarOpen(false);
      localStorage.setItem('evicamp_sidebar_open', 'false');
      programarRestauracionFoco(view);
    };
    window.addEventListener('keydown', handleAtajoSesion, { capture: true });
    return () => window.removeEventListener('keydown', handleAtajoSesion, { capture: true });
  }, []);

  // Estado para el Enrutador Interno


  // Valida la sesión al abrir la app, cada minuto y al volver a la pestaña.
  // Si el empleado fue desactivado o borrado, o le cambiaron los permisos, se aplica enseguida.
  useEffect(() => {
    // Aplicar el tema elegido (o el predeterminado de este sitio) al cargar
      const tema = leerTema();
      if (tema === 'monochrome' || (tema as string) === 'dark') {
        document.documentElement.classList.add('theme-monochrome');
        document.documentElement.setAttribute('data-theme', 'dark');
      } else if (tema !== 'classic') {
        document.documentElement.setAttribute('data-theme', tema);
      }
    aplicarTamanoInterfaz(leerTamanoInterfaz()); // tamaño elegido en Ajustes > Apariencia

    let activo = true;
    const revisar = async () => {
      const resultado = await validarSesion();
      if (!activo) return;
      if (resultado === 'sin-conexion') {
        // Un corte de internet no cierra la sesión abierta. Si la app recién abre sin internet y esta PC
        // no tiene una sesión guardada, se muestra el login (no se queda en "Inicializando...").
        setIsLoading(false);
        return;
      }
      if (resultado) void cargarTiposNegocio(); // tipo de negocio (Ajustes → Tipo de negocio); mientras, el recordado
      setEmpleado(resultado);
      setIsLoading(false);
      // Con sesión y con internet: dejar listas las copias para trabajar sin internet
      if (resultado) precargarParaSinInternet();
    };
    revisar();
    const intervalo = setInterval(revisar, REVALIDAR_CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') revisar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      activo = false;
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, []);

  if (modoTiendaWeb) {
    return (
      <TiendaWeb
        onIrAlSistema={() => {
          setModoTiendaWeb(false);
          try {
            history.pushState(null, '', window.location.pathname);
          } catch {
            window.location.hash = '';
          }
        }}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-[var(--alto-pantalla)] bg-[var(--color-surface)] flex items-center justify-center">
        <span className="font-mono text-sm text-[var(--color-ink)] uppercase animate-pulse flex items-center space-x-2">
          <div className="w-2 h-2 bg-[var(--color-accent-dark)]"></div>
          <span>Inicializando Sistema...</span>
        </span>
      </div>
    );
  }

  if (!empleado) {
    // Recién iniciada la sesión también se dejan listas las copias para trabajar sin internet (antes
    // esperaba a la revisión de sesión del minuto siguiente: un corte en ese minuto dejaba la PC sin copias)
    return <Login onLoginSuccess={async (nuevo) => { if (nuevo) await cargarTiposNegocio(); setCurrentView(seccionInicial(nuevo?.permisos)); setEmpleado(nuevo); if (nuevo) precargarParaSinInternet(); }} />;
  }

  // Si le quitaron el permiso del módulo que tenía abierto (o no es de su tipo de negocio), se muestra la primera
  // sección que puede ver (Caja en un negocio de Comercio, como siempre)
  const vista = puedeVerSeccion(empleado.permisos, currentView) ? currentView : seccionInicial(empleado.permisos);

  // Motor de Renderizado Condicional
  const renderCurrentView = () => {
    switch (vista) {
      case 'inventario':
        return <Inventario onNavigate={handleNavigate} />;
      case 'conteos':
        return <Conteos />;
      case 'proveedores':
        return <Proveedores />;
      case 'pos':
        return <POS onNavigate={handleNavigate} />;
      case 'clientes': // sección Clientes (antes Créditos)
        return <Clientes onNavigate={handleNavigate} />;
      case 'finanzas': // <--- CONECTAMOS LA PANTALLA DE FINANZAS
        return <FinanzasSeccion key={navState?.finanzasTab || 'finanzas'} pestanaInicial={navState?.finanzasTab} />;
      case 'utilidades':
        return <Utilidades onNavigate={handleNavigate} vistaInicial={navState?.utilidadesTab} />;
      case 'configuracion': // <--- AÑADE ESTO
        return <Configuraciones />;
      // Talleres y servicios: se están trayendo desde SiuMax Servic (pasos 3e a 3h)
      case 'salidas':
        return <Salidas salidaIdInicial={navState?.salidaId} onVolver={navState?.volverA ? () => handleNavigate(navState.volverA, { utilidadesTab: navState.volverTab, salidaId: undefined }) : undefined} />;
      case 'agenda':
        return <Agenda onIrAPagos={() => handleNavigate('finanzas', { finanzasTab: 'PAGOS' })} />;
      case 'taller':
        return <Taller />;
      case 'contratos':
        return <Contratos />;
      case 'encargos':
        return <Encargos onNavigatePOS={() => handleNavigate('pos')} />;
      default:
        return (
          <div className="border border-dashed border-[var(--color-border)] p-12 text-center">
            <span className="text-[var(--color-muted)] font-mono uppercase text-xs">Módulo [{currentView}] en desarrollo</span>
          </div>
        );
    }
  };

  // En pantallas menores a 1024px (tablet/celular), al elegir un módulo se cierra el menú deslizable
  function handleNavigate(view: string, state?: any) {
    if (!puedeVerSeccion(empleado?.permisos, view)) return;
    setNavState(state ?? null);
    setCurrentView(view);
    if (window.innerWidth < 1024) setIsSidebarOpen(false);
  }

  const IconoSeccion = MENU_SECCIONES.flatMap((g) => g.items).find((i) => i.id === vista)?.icon;

  return (
    <SesionProvider empleado={empleado}>
    <AlertaYape />
    <AlarmaPagos onVerPagos={() => handleNavigate('finanzas', { finanzasTab: 'PAGOS' })} />
    <div className="flex h-[var(--alto-pantalla)] w-full bg-[var(--color-surface)] overflow-hidden">
      <SideBar
        isOpen={isSidebarOpen}
        currentView={vista}
        onNavigate={handleNavigate}
        onClose={handleCloseSidebar}
        onToggle={toggleSidebar}
        permisos={empleado.permisos}
      />

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[var(--color-bg)]">

        {/* Aviso de vencimiento del plan (solo clientes con plan en el Panel de Control) */}
        <AvisoSuscripcion />
        {/* Modo sin internet: "Sin internet — la caja sigue funcionando", subida y errores */}
        <BarraConexion />

        {/* BARRA SUPERIOR SOLO EN TABLET/CELULAR: en esas pantallas el menú está oculto y este botón lo abre */}
        <header className="lg:hidden shrink-0 h-12 grid grid-cols-[auto_1fr_auto] items-center px-2 bg-[var(--color-ink)] border-b-2 border-[var(--color-accent)] font-mono">
          <button
            onClick={toggleSidebar}
            aria-label="Abrir menú de sesiones"
            aria-expanded={isSidebarOpen}
            className="flex items-center gap-2 h-8 px-2 border border-[var(--color-accent)] text-white cursor-pointer active:bg-[var(--color-accent)] active:text-[var(--color-ink)]"
          >
            <Menu size={18} />
            <span className="text-xs font-black uppercase tracking-widest">Menú</span>
          </button>
          {/* Título de la sección (en celular la cabecera de cada sección no lo repite): icono + nombre bien visible */}
          <div className="flex items-center justify-center gap-2 min-w-0 px-2">
            {IconoSeccion && (
              <span className="w-7 h-7 flex items-center justify-center bg-[var(--color-accent)] text-[var(--color-ink)] shrink-0" aria-hidden="true">
                <IconoSeccion size={16} strokeWidth={2.5} />
              </span>
            )}
            <span className="text-sm font-black uppercase tracking-[0.2em] text-white truncate">
              {NOMBRES_SESIONES[vista] || vista}
            </span>
          </div>
          <div className="w-[76px]" aria-hidden="true" />
        </header>

        <section className="p-0 flex-1 min-w-0 overflow-y-auto overflow-x-hidden">
          {renderCurrentView()}
        </section>
      </main>
    </div>
    </SesionProvider>
  );
};

export default App;




