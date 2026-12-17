import React, { useState, useEffect, useRef } from 'react';
import { 
  ShoppingCart, Users, Package, 
  Truck, ClipboardCheck, Wallet, 
  Settings, BarChart3, X, LogOut, Download, Monitor, CreditCard,
  CalendarDays, PackageMinus, Repeat, Wrench, ClipboardList
} from 'lucide-react';
import { usePuedeInstalar, instalarApp, useHayInstaladorPC, descargarInstaladorPC } from '../utils/instalarApp';
import { useSuscripcion, fechaPe, abrirPago } from './AvisoSuscripcion';

// IMPORTAMOS EL LOGO Y SUPABASE
import logoEvicamp from '../assets/logo.png';
import { supabase } from '../db/supabase';
import { puedeVerSeccion, tienePermiso, useEmpleado } from '../utils/permisos';
import { seccionDelNegocio, useTiposNegocio, type IdTipoNegocio } from '../utils/tiposNegocio';
import { cerrarSesion } from '../utils/sesion';
import { programarRestauracionFoco } from '../utils/navegacionSesion';
import { NOMBRE_SITIO } from '../utils/tema';
import { usePagosConAviso } from '../utils/pagosEmpresa';

interface SideBarProps {
  isOpen: boolean;
  currentView: string;
  onNavigate: (view: string) => void;
  onClose: () => void; // Contrae el menú (o cierra el panel deslizable en tablet/celular)
  onToggle: () => void; // Tocar el logo abre o contrae el menú
  permisos?: any; // <--- AÑADIMOS LOS PERMISOS
}

// Secciones del menú, en orden. El grupo "Servicios" (SiuMax Nego, paso 3b) solo sale si el negocio eligió
// "Talleres y servicios" en Ajustes → Tipo de negocio; Caja y Finanzas solo si eligió Comercio.
export const MENU_SECCIONES = [
  {
    category: 'Operaciones',
    items: [
      { id: 'pos', name: 'Caja', icon: ShoppingCart },
      { id: 'clientes', name: 'Clientes', icon: Users },
      { id: 'encargos', name: 'Encargos', icon: ClipboardList }, // Cotizaciones + Pedidos (12/11/2026), Comercio y Servicios
    ]
  },
  {
    category: 'Servicios',
    items: [
      { id: 'agenda', name: 'Agenda', icon: CalendarDays },
      { id: 'salidas', name: 'Salidas', icon: PackageMinus },
      { id: 'contratos', name: 'Contratos', icon: Repeat },
      { id: 'taller', name: 'Taller', icon: Wrench },
    ]
  },
  {
    category: 'Almacén',
    items: [
      { id: 'inventario', name: 'Inventario', icon: Package },
      { id: 'conteos', name: 'Conteos', icon: ClipboardCheck },
    ]
  },
  {
    category: 'Gestión',
    items: [
      { id: 'finanzas', name: 'Finanzas', icon: Wallet },
      { id: 'utilidades', name: 'Utilidades', icon: BarChart3 },
      { id: 'configuracion', name: 'Ajustes', icon: Settings },
    ]
  }
];

// Atajos Alt + 1…9 y Alt + 0 (la décima): las secciones del tipo de negocio, en el orden del menú. Solo Comercio:
// Caja 1, Clientes 2, Inventario 3, Conteos 4, Finanzas 5, Utilidades 6, Ajustes 7 (igual que antes de Nego).
// Encargos (antes Cotizaciones, paso 3h) va al final de los atajos para que los números de siempre no cambien.
export const atajosSesiones = (tipos?: IdTipoNegocio[]) => {
  const ids = MENU_SECCIONES.flatMap((g) => g.items.map((i) => i.id)).filter((id) => seccionDelNegocio(id, tipos));
  return [...ids.filter((id) => id !== 'encargos'), ...ids.filter((id) => id === 'encargos')].slice(0, 10);
};
export const teclaAtajo = (id: string, tipos?: IdTipoNegocio[]) => {
  const i = atajosSesiones(tipos).indexOf(id);
  return i < 0 ? '' : String((i + 1) % 10);
};

// Tiempo sin usar el menú abierto antes de que se contraiga solo
const AUTO_OCULTAR_MS = 8000;

export const SideBar: React.FC<SideBarProps> = ({ isOpen, currentView, onNavigate, onClose, onToggle, permisos }) => {
  const [empresaData, setEmpresaData] = useState({ nombre: NOMBRE_SITIO, logo: logoEvicamp });
  const puedeInstalar = usePuedeInstalar();
  const hayInstaladorPC = useHayInstaladorPC();

  // Pagar el plan de SiuMax (también por adelantado): solo lo ve el dueño, no los trabajadores
  const suscripcion = useSuscripcion();
  const empleado = useEmpleado();
  const esDueno = empleado?.rol === 'Administrador' || tienePermiso(empleado?.permisos, 'sistema_acceso_total');
  const pagarUrl = esDueno ? suscripcion?.pagar_url : null;

  // === TEMPORIZADOR DE AUTO-OCULTADO ===
  // Mientras el menú está abierto cuenta el tiempo sin actividad; con el mouse encima queda en pausa.
  const [restante, setRestante] = useState(AUTO_OCULTAR_MS);
  const [enPausa, setEnPausa] = useState(false);
  const encima = useRef(false);
  const ultimaActividad = useRef(0);
  const cerrar = useRef(onClose);
  useEffect(() => { cerrar.current = onClose; });

  // === GESTO DE DESLIZAR (solo tablet/celular) ===
  // Arrastrar el dedo a la derecha abre el menú; a la izquierda lo cierra. El panel sigue al dedo.
  const asideRef = useRef<HTMLElement>(null);
  const estadoGesto = useRef({ abierto: isOpen, abrir: onToggle, cerrar: onClose });
  useEffect(() => { estadoGesto.current = { abierto: isOpen, abrir: onToggle, cerrar: onClose }; });
  useEffect(() => {
    const esMovil = () => window.matchMedia('(max-width: 1023px)').matches;
    // No robar el gesto a tablas o listas que se desplazan de lado, ni a campos de texto/deslizadores
    const enZonaConScrollLateral = (el: EventTarget | null) => {
      let n = el as HTMLElement | null;
      while (n && n !== document.body) {
        // Un campo solo se respeta si ya estás escribiendo en él (o es un deslizador); si no, el gesto abre el menú
        if ((n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') && (n === document.activeElement || (n as HTMLInputElement).type === 'range')) return true;
        const ox = getComputedStyle(n).overflowX;
        // Solo si esa tabla todavía puede moverse hacia la izquierda (si ya está al inicio, el gesto abre el menú)
        if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth + 2 && n.scrollLeft > 2) return true;
        n = n.parentElement;
      }
      return false;
    };
    let ini: { x: number; y: number; t: number; abierto: boolean } | null = null;
    let modo: 'nada' | 'arrastre' | 'descartado' = 'nada';
    let ancho = 0;
    let dxFinal = 0;

    const limpiar = () => {
      const a = asideRef.current;
      if (a) { a.style.transform = ''; a.style.transition = ''; }
    };
    const onStart = (e: TouchEvent) => {
      ini = null; modo = 'nada';
      if (!esMovil() || e.touches.length !== 1) return;
      const abierto = estadoGesto.current.abierto;
      if (!abierto) {
        if (document.querySelector('[role="dialog"]') || document.querySelector('.fixed.inset-0.z-50')) return;
        if (enZonaConScrollLateral(e.target)) return;
      }
      const t = e.touches[0];
      ini = { x: t.clientX, y: t.clientY, t: Date.now(), abierto };
    };
    const onMove = (e: TouchEvent) => {
      if (!ini || modo === 'descartado') return;
      const t = e.touches[0];
      const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
      if (modo === 'nada') {
        // Desde el primer movimiento de lado se frena al navegador (si no, Chrome empieza a mover la página o su gesto de "volver")
        const sentidoInicial = ini.abierto ? dx < 0 : dx > 0;
        if (sentidoInicial && Math.abs(dx) > Math.abs(dy) && e.cancelable) e.preventDefault();
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        // El pulgar hace una curva: basta con que vaya más de lado que de arriba/abajo
        const horizontal = Math.abs(dx) > Math.abs(dy);
        const sentidoOk = ini.abierto ? dx < 0 : dx > 0;
        if (!horizontal || !sentidoOk) { modo = 'descartado'; return; }
        modo = 'arrastre';
        const a = asideRef.current;
        ancho = a?.offsetWidth || 260;
        if (a) a.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      dxFinal = dx;
      const a = asideRef.current;
      if (!a) return;
      const x = ini.abierto ? Math.min(0, dx) : Math.min(0, -ancho + dx);
      a.style.transform = `translateX(${x}px)`;
    };
    const onEnd = () => {
      if (!ini || modo !== 'arrastre') { ini = null; modo = 'nada'; return; }
      const rapido = Math.abs(dxFinal) / Math.max(1, Date.now() - ini.t) > 0.5;
      const suficiente = Math.abs(dxFinal) > ancho * 0.3 || (rapido && Math.abs(dxFinal) > 40);
      const estabaAbierto = ini.abierto;
      ini = null; modo = 'nada';
      limpiar();
      if (!suficiente) return;
      if (estabaAbierto) estadoGesto.current.cerrar();
      else estadoGesto.current.abrir();
    };
    // Que el navegador no use "deslizar de lado" para ir atrás/adelante dentro del sistema
    document.documentElement.style.overscrollBehaviorX = 'none';
    document.body.style.overscrollBehaviorX = 'none';
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  const marcarActividad = () => {
    ultimaActividad.current = Date.now();
    setRestante(AUTO_OCULTAR_MS);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    marcarActividad();
    if (!isOpen) return;

    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      programarRestauracionFoco(currentView);
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      
      const sidebarEl = document.getElementById('evicamp-sidebar');
      if (!sidebarEl) return;
      
      const allButtons = Array.from(sidebarEl.querySelectorAll('button:not([disabled])')) as HTMLButtonElement[];
      const buttons = allButtons.filter(btn => btn.offsetParent !== null);
      if (buttons.length === 0) return;

      const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
      
      let nextIndex = 0;
      if (currentIndex !== -1) {
        if (e.key === 'ArrowDown') {
          nextIndex = Math.min(buttons.length - 1, currentIndex + 1);
        } else {
          nextIndex = Math.max(0, currentIndex - 1);
        }
      }
      
      buttons[nextIndex]?.focus();
      return;
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      programarRestauracionFoco(currentView);
      return;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    ultimaActividad.current = Date.now();
    const intervalo = setInterval(() => {
      if (encima.current) {
        ultimaActividad.current = Date.now();
        setRestante(AUTO_OCULTAR_MS);
        return;
      }
      const quedan = AUTO_OCULTAR_MS - (Date.now() - ultimaActividad.current);
      if (quedan <= 0) cerrar.current();
      else setRestante(quedan);
    }, 100);
    return () => clearInterval(intervalo);
  }, [isOpen]);

  const alTocarLogo = () => {
    marcarActividad();
    onToggle();
  };

  // 🔥 FOCUS TRAP Y GESTIÓN DE FOCO PRIORITARIA ENTRE SIDEBAR Y SESIONES
  useEffect(() => {
    if (isOpen) {
      // 1. Cuando se abre el sidebar, enviar el foco directo con prioridad al botón de la vista actual
      const enfocarActivo = () => {
        const activeBtn = document.getElementById(`sidebar-btn-${currentView}`);
        if (activeBtn) {
          activeBtn.focus();
        } else {
          const first = document.querySelector('#evicamp-sidebar button:not([disabled])') as HTMLElement;
          if (first) first.focus();
          else document.getElementById('evicamp-sidebar')?.focus();
        }
      };

      enfocarActivo();
      const timer = setTimeout(enfocarActivo, 30);

      // 2. Focus Trap de Captura: si cualquier elemento de la sesión intenta robar el foco mientras el sidebar está abierto, regresarlo de inmediato al sidebar
      const handleFocusTrap = (e: FocusEvent) => {
        if (document.querySelector('[role="dialog"]') || document.querySelector('.fixed.inset-0.z-50')) return;
        const sidebarEl = document.getElementById('evicamp-sidebar');
        if (!sidebarEl) return;
        if (e.target && !sidebarEl.contains(e.target as Node)) {
          e.preventDefault();
          e.stopPropagation();
          enfocarActivo();
        }
      };

      // 3. Listener global de teclado en fase de captura mientras el sidebar está abierto
      const handleGlobalKeyDown = (e: KeyboardEvent) => {
        marcarActividad();
        if (document.querySelector('[role="dialog"]') || document.querySelector('.fixed.inset-0.z-50')) return;

        // 🛡️ Las flechas laterales (izquierda / derecha) NUNCA deben salir del sidebar ni saltar a la sesión
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        const sidebarEl = document.getElementById('evicamp-sidebar');
        if (!sidebarEl) return;

        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          programarRestauracionFoco(currentView);
          return;
        }

        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          const allButtons = Array.from(sidebarEl.querySelectorAll('button:not([disabled])')) as HTMLButtonElement[];
          const buttons = allButtons.filter(btn => btn.offsetParent !== null);
          if (buttons.length === 0) return;

          const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
          let nextIndex = 0;
          if (currentIndex !== -1) {
            if (e.key === 'ArrowDown') {
              nextIndex = Math.min(buttons.length - 1, currentIndex + 1);
            } else {
              nextIndex = Math.max(0, currentIndex - 1);
            }
          }
          buttons[nextIndex]?.focus();
          return;
        }

        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          programarRestauracionFoco(currentView);
          return;
        }
      };

      document.addEventListener('focusin', handleFocusTrap, { capture: true });
      window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });

      return () => {
        clearTimeout(timer);
        document.removeEventListener('focusin', handleFocusTrap, { capture: true });
        window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
      };
    } else {
      // Cuando se oculta, devolver el foco al elemento principal de la sesión actual
      programarRestauracionFoco(currentView);
    }
  }, [isOpen, currentView]);

  useEffect(() => {
    const fetchEmpresa = async () => {
      try {
        const { data, error } = await supabase.from('empresa_config').select('nombre_empresa, logo_url').limit(1).single();
        if (data && !error) {
          setEmpresaData({
            nombre: data.nombre_empresa || NOMBRE_SITIO,
            logo: data.logo_url || logoEvicamp
          });
        }
      } catch (error) {
        console.error("Error cargando logo en sidebar", error);
      }
    };
    fetchEmpresa();
  }, []);

  // Qué módulos puede ver: la regla vive en utils/permisos (la misma que usa App para bloquear el acceso)
  const tipos = useTiposNegocio(); // al cambiar el tipo en Ajustes, el menú cambia al instante
  const pagosConAviso = usePagosConAviso(); // campanita de Finanzas › Pagos (10/12/2026)
  const tieneAcceso = (modulo: string) => seccionDelNegocio(modulo, tipos) && puedeVerSeccion(permisos, modulo);

  // Modulos divididos por Categorías Lógicas con sus Iconos asignados
  const menuGroupsRaw = MENU_SECCIONES;

  // Filtramos los items según los permisos. Si una categoría entera (ej. Administración) se queda sin items, se oculta.
  const menuGroups = menuGroupsRaw
    .map(group => ({
      ...group,
      items: group.items.filter(item => tieneAcceso(item.id))
    }))
    .filter(group => group.items.length > 0);

  return (
    <>
    {/* FONDO OSCURO: solo en tablet/celular cuando el menú está abierto; al tocarlo se cierra */}
    {isOpen && (
      <div
        data-fondo-menu
        className="fixed inset-0 bg-black/60 backdrop-blur-sm z-30 lg:hidden"
        onClick={() => {
          onClose();
          programarRestauracionFoco(currentView);
        }} 
        aria-hidden="true"
      ></div>
    )}

    {/* En tablet/celular el menú es un panel deslizable sobre el contenido; en escritorio es una columna fija que se expande o contrae */}
    <aside
      ref={asideRef}
      id="evicamp-sidebar"
      data-sidebar-open={isOpen ? "true" : "false"}
      tabIndex={-1}
      onMouseEnter={() => { encima.current = true; setEnPausa(true); }}
      onMouseLeave={() => { encima.current = false; setEnPausa(false); marcarActividad(); }}
      onPointerDown={marcarActividad}
      onKeyDown={handleKeyDown}
      onFocus={marcarActividad}
      className={`fixed inset-y-0 left-0 z-40 w-max min-w-[13rem] max-w-[85vw] ${isOpen ? 'translate-x-0' : '-translate-x-full'} transition-transform duration-200 ease-out lg:relative lg:max-w-none lg:translate-x-0 lg:z-20 ${isOpen ? 'lg:w-max lg:min-w-0' : 'lg:w-16 lg:min-w-0'} border-r border-[var(--color-border)] bg-white flex flex-col h-full shrink-0 font-mono overflow-hidden`}
    >

      {/* LÍNEA DE TENSIÓN LATERAL VERDE ESTÁTICA */}
      <div className="absolute top-0 left-0 w-1 h-full bg-[var(--color-accent)]"></div>

      {/* BRANDING HEADER CON LOGO: tocar el logo abre o contrae el menú */}
      <div className={`h-12 border-b border-[var(--color-border)] flex items-center ${isOpen ? 'justify-between gap-2 px-3' : 'justify-center'} bg-[var(--color-ink)] ml-1`}>
        {isOpen ? (
          <button
            onClick={alTocarLogo}
            title="Contraer menú"
            aria-label="Contraer menú"
            aria-expanded={true}
            className="flex items-center gap-2 overflow-hidden cursor-pointer group text-left focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
          >
            {/* Logo en bloque técnico */}
            <div className="w-8 h-8 bg-white border border-[var(--color-accent)] flex items-center justify-center p-0.5 shrink-0 transition-transform group-hover:scale-110">
              <img src={empresaData.logo} alt="Logo Empresa" className="w-full h-full object-contain" />
            </div>
            <h1 className="text-white font-black tracking-[0.1em] text-base uppercase whitespace-nowrap">
              {empresaData.nombre}<span className="text-[var(--color-accent)]">.</span>
            </h1>
          </button>
        ) : (
          /* Logo centrado cuando la barra está colapsada: brilla para indicar que se toca para desplegar */
          <button
            onClick={alTocarLogo}
            title="Toca el logo para desplegar el menú"
            aria-label="Desplegar menú"
            aria-expanded={false}
            className="logo-brillo w-9 h-9 bg-white border border-[var(--color-accent)] flex items-center justify-center p-1 shrink-0 cursor-pointer transition-transform hover:scale-110"
          >
            <img src={empresaData.logo} alt="Logo Empresa" className="w-full h-full object-contain" />
          </button>
        )}
        
        {isOpen && <div className="hidden lg:block w-2 h-2 bg-[var(--color-accent)] animate-pulse shrink-0"></div>}
        {isOpen && (
          <button
            onClick={onClose}
            aria-label="Cerrar menú"
            className="lg:hidden p-2 -mr-1 text-white hover:text-[var(--color-accent)] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        )}
      </div>

      {/* NAVIGATION MENU */}
      <nav className="flex-1 py-4 short:py-2 overflow-y-auto custom-scrollbar bg-white ml-1 overflow-x-hidden">
        
        {menuGroups.map((group, index) => (
          <div key={index} className="mb-5 short:mb-3 last:mb-0">
            
            {/* CATEGORY HEADER CON ACENTO VERDE */}
            <div className={`flex items-center gap-2 mb-2 short:mb-1 ${isOpen ? 'px-3' : 'justify-center'}`}>
              {isOpen ? (
                <>
                  <div className="h-[2px] w-3 bg-[var(--color-accent)] shrink-0"></div>
                  <span className="text-xs font-black text-[var(--color-ink)] uppercase tracking-[0.2em] whitespace-nowrap">
                    {group.category}
                  </span>
                </>
              ) : (
                /* Cuando está cerrado, la categoría se vuelve solo una línea separadora */
                <div className="h-[2px] w-6 bg-[var(--color-border)]"></div>
              )}
            </div>

            {/* ITEMS DE LA CATEGORÍA */}
            <div className="space-y-1 px-1.5">
              {group.items.map((item) => {
                const isActive = currentView === item.id;
                const Icon = item.icon; 
                return (
                  <button
                    key={item.id}
                      id={`sidebar-btn-${item.id}`}
                    onClick={() => {
                        onNavigate(item.id);
                        onClose();
                      }}
                    title={teclaAtajo(item.id, tipos) ? `${item.name} (Alt + ${teclaAtajo(item.id, tipos)})` : item.name}
                    className={`w-full text-left py-3 short:py-2 text-xs font-black uppercase tracking-wider transition-all border rounded-none flex items-center cursor-pointer ${
                      isOpen ? 'pl-3 pr-2 gap-3 justify-between' : 'justify-center px-0'
                    } ${
                      isActive 
                        ? 'border-[var(--color-ink)] bg-[var(--color-accent)] text-[var(--color-ink)] shadow-[3px_3px_0_0_var(--color-ink)] translate-x-[-2px] translate-y-[-2px] focus:outline-none focus:ring-4 focus:ring-[var(--color-ink)] focus:ring-offset-2' 
                        : 'border-transparent text-[var(--color-muted)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] hover:bg-[var(--color-accent)]/5 focus:outline-none focus:border-[var(--color-ink)] focus:bg-[var(--color-accent)] focus:text-[var(--color-ink)] focus:shadow-[3px_3px_0_0_var(--color-ink)] focus:translate-x-[-2px] focus:translate-y-[-2px] focus:ring-4 focus:ring-[var(--color-ink)] focus:ring-offset-2'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="relative shrink-0">
                        <Icon size={18} className="shrink-0" />
                        {/* 10/12/2026: campanita de Finanzas › Pagos (vencidos o por vencer) */}
                        {item.id === 'finanzas' && pagosConAviso > 0 && (
                          <span className="absolute -top-2 -right-2 min-w-[16px] h-4 px-1 flex items-center justify-center bg-[var(--color-danger)] text-white text-[9px] font-black leading-none" title={`${pagosConAviso} pago(s) por atender`}>{pagosConAviso}</span>
                        )}
                      </span>
                      {isOpen && <span className="whitespace-nowrap">{item.name}</span>}
                    </div>
                    {isOpen && isActive && <div className="w-2 h-2 bg-[var(--color-ink)] shrink-0"></div>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

            <div className="px-1.5 py-1.5 border-t border-[var(--color-border)] mt-auto flex flex-col gap-1">
        {/* Pagar el plan (por adelantado o al vencer): abre Mercado Pago en otra pestaña/navegador */}
        {pagarUrl && (
          <button
            onClick={() => abrirPago(pagarUrl)}
            title={!isOpen ? `Pagar plan${suscripcion?.proximo_pago ? ` (vence ${fechaPe(suscripcion.proximo_pago)})` : ''}` : undefined}
            aria-label="Pagar plan de SiuMax"
            className={`w-full text-left py-2 short:py-1.5 text-xs font-black uppercase tracking-wider transition-all border-2 rounded-none flex items-center cursor-pointer border-[var(--color-info)] text-[var(--color-info)] bg-[var(--color-info)]/5 hover:bg-[var(--color-info)] hover:text-white hover:shadow-[3px_3px_0_0_var(--color-ink)] hover:translate-x-[-2px] hover:translate-y-[-2px] focus:outline-none focus:bg-[var(--color-info)] focus:text-white focus:shadow-[3px_3px_0_0_var(--color-ink)] focus:translate-x-[-2px] focus:translate-y-[-2px] ${
              isOpen ? 'pl-3 pr-2 gap-3 justify-between' : 'justify-center px-0'
            }`}
          >
            <div className="flex items-center gap-3">
              <CreditCard size={18} className="shrink-0" />
              {isOpen && (
                <span className="flex flex-col leading-tight">
                  <span className="whitespace-nowrap">Pagar plan</span>
                  {suscripcion?.proximo_pago && (
                    <span className="text-[10px] font-bold normal-case tracking-normal opacity-80 whitespace-nowrap">
                      Vence {fechaPe(suscripcion.proximo_pago)}
                    </span>
                  )}
                </span>
              )}
            </div>
          </button>
        )}
        {/* Solo aparece si el navegador permite instalar y la app aún no está instalada */}
        {puedeInstalar && (
          <button
            onClick={instalarApp}
            title={!isOpen ? "Instalar app" : undefined}
            aria-label="Instalar app SiuMax"
            className={`w-full text-left py-2 short:py-1.5 text-xs font-black uppercase tracking-wider transition-all border-2 rounded-none flex items-center cursor-pointer border-[var(--color-accent)] text-[var(--color-accent)] bg-[var(--color-accent)]/5 hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)] hover:shadow-[3px_3px_0_0_var(--color-ink)] hover:translate-x-[-2px] hover:translate-y-[-2px] focus:outline-none focus:bg-[var(--color-accent)] focus:text-[var(--color-ink)] focus:shadow-[3px_3px_0_0_var(--color-ink)] focus:translate-x-[-2px] focus:translate-y-[-2px] ${
              isOpen ? 'pl-3 pr-2 gap-3 justify-between' : 'justify-center px-0'
            }`}
          >
            <div className="flex items-center gap-3">
              <Download size={18} className="shrink-0" />
              {isOpen && <span className="whitespace-nowrap">Instalar app</span>}
            </div>
          </button>
        )}
        {hayInstaladorPC && (
          <button
            onClick={descargarInstaladorPC}
            title={!isOpen ? "Descargar app para PC" : undefined}
            aria-label="Descargar app SiuMax para PC"
            className={`w-full text-left py-2 short:py-1.5 text-xs font-black uppercase tracking-wider transition-all border-2 rounded-none flex items-center cursor-pointer border-[var(--color-ink)] text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-white hover:shadow-[3px_3px_0_0_var(--color-accent)] hover:translate-x-[-2px] hover:translate-y-[-2px] focus:outline-none focus:bg-[var(--color-ink)] focus:text-white focus:shadow-[3px_3px_0_0_var(--color-accent)] focus:translate-x-[-2px] focus:translate-y-[-2px] ${
              isOpen ? 'pl-3 pr-2 gap-3 justify-between' : 'justify-center px-0'
            }`}
          >
            <div className="flex items-center gap-3">
              <Monitor size={18} className="shrink-0" />
              {isOpen && <span className="whitespace-nowrap">App para PC</span>}
            </div>
          </button>
        )}
        <button
          onClick={async () => {
            await cerrarSesion();
            window.location.reload();
          }}
          title={!isOpen ? "Salida" : undefined}
          aria-label="Cerrar sesión"
          className={`w-full text-left py-2 short:py-1.5 text-xs font-black uppercase tracking-wider transition-all border-2 rounded-none flex items-center cursor-pointer border-transparent text-[var(--color-muted)] hover:border-red-600 hover:text-red-600 hover:bg-red-50 hover:shadow-[3px_3px_0_0_#dc2626] hover:translate-x-[-2px] hover:translate-y-[-2px] focus:outline-none focus:border-red-600 focus:text-red-600 focus:bg-red-50 focus:shadow-[3px_3px_0_0_#dc2626] focus:translate-x-[-2px] focus:translate-y-[-2px] ${
            isOpen ? 'pl-3 pr-2 gap-3 justify-between' : 'justify-center px-0'
          }`}
        >
          <div className="flex items-center gap-3">
            <LogOut size={18} className="shrink-0" />
            {isOpen && <span className="whitespace-nowrap">SALIDA</span>}
          </div>
        </button>
      </div>

      {/* FOOTER TÉCNICO: con el menú abierto muestra el temporizador de auto-ocultado */}
      <div className={`px-3 py-3 border-t border-[var(--color-border)] bg-[var(--color-ink)] ml-1 flex ${isOpen ? 'flex-col gap-2' : 'justify-center'}`}>
        {isOpen ? (
          <>
            <div className="flex justify-between items-center gap-2">
              <span className="text-[12px] font-black text-[var(--color-accent)] uppercase tracking-wider whitespace-nowrap">
                {enPausa ? 'Ocultar: pausa' : `Ocultar en ${Math.ceil(restante / 1000)}s`}
              </span>
            </div>
            <div className="h-1 w-full bg-[var(--color-accent)]/20 overflow-hidden" aria-hidden="true">
              <div
                className="h-full bg-[var(--color-accent)] transition-[width] duration-100 ease-linear"
                style={{ width: `${(restante / AUTO_OCULTAR_MS) * 100}%` }}
              ></div>
            </div>
          </>
        ) : (
          <div className="flex gap-1 shrink-0">
             <div className="w-1 h-3 bg-[var(--color-accent)]/30"></div>
             <div className="w-1 h-3 bg-[var(--color-accent)]/60"></div>
             <div className="w-1 h-3 bg-[var(--color-accent)]"></div>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};











