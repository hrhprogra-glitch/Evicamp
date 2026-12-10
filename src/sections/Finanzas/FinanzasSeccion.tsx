// Finanzas con dos pestañas (10/12/2026): «Caja» (la Tesorería de siempre, comercio) y «Pagos» (préstamos,
// luz, agua, Verisure, facturas y recibos; solo administradores). En un negocio de comercio (Evicamp) se abre en
// Caja como siempre; en uno solo de servicios (ecosistema) no hay caja y se ve directo Pagos.
// Al cambiar de pestaña la otra se DESMONTA: el teclado de la caja no se cruza con el de Pagos.
import React, { useState } from 'react';
import { CalendarClock, Wallet } from 'lucide-react';
import { Finanzas } from './index';
import { PagosEmpresa } from './Pagos/PagosEmpresa';
import { tienePermiso, useEmpleado } from '../../utils/permisos';
import { useTiposNegocio } from '../../utils/tiposNegocio';
import { usePagosConAviso } from '../../utils/pagosEmpresa';

export type PestanaFinanzas = 'CAJA' | 'PAGOS';

export const FinanzasSeccion: React.FC<{ pestanaInicial?: PestanaFinanzas }> = ({ pestanaInicial }) => {
  const permisos = useEmpleado()?.permisos;
  const tipos = useTiposNegocio();
  const verCaja = tipos.includes('comercio')
    && (tienePermiso(permisos, 'caja_abrir_cerrar_turno') || tienePermiso(permisos, 'caja_ingresos_egresos'));
  const verPagos = tienePermiso(permisos, 'gerencia_configuracion_sistema');
  const conAviso = usePagosConAviso();
  const [pestana, setPestana] = useState<PestanaFinanzas>(() =>
    (pestanaInicial === 'PAGOS' && verPagos) || !verCaja ? 'PAGOS' : 'CAJA');
  const activa: PestanaFinanzas = pestana === 'PAGOS' && verPagos ? 'PAGOS' : verCaja ? 'CAJA' : 'PAGOS';

  const pestanas = (
    <div role="tablist" aria-label="Finanzas" className="pestanas-sobrias flex w-fit">
      {verCaja && (
        <button id="btn-tab-finanzas-caja" type="button" role="tab" aria-selected={activa === 'CAJA'} data-activa={activa === 'CAJA'}
          onClick={() => setPestana('CAJA')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); document.getElementById('btn-tab-finanzas-pagos')?.focus(); }
            else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); }
          }}
          className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider whitespace-nowrap rounded-none cursor-pointer">
          <Wallet size={14} /> Caja
        </button>
      )}
      <button id="btn-tab-finanzas-pagos" type="button" role="tab" aria-selected={activa === 'PAGOS'} data-activa={activa === 'PAGOS'}
        onClick={() => setPestana('PAGOS')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); document.getElementById('btn-tab-finanzas-caja')?.focus(); }
          else if (['ArrowRight', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); }
          else if (e.key === 'ArrowDown' && activa === 'PAGOS') { e.preventDefault(); e.stopPropagation(); document.getElementById('btn-nuevo-pago')?.focus(); }
        }}
        className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider whitespace-nowrap rounded-none cursor-pointer">
        <CalendarClock size={14} /> Pagos
        {conAviso > 0 && <span className="ml-1 bg-[var(--color-danger)] text-white text-[10px] font-black px-1.5 py-0.5 leading-none">{conAviso}</span>}
      </button>
    </div>
  );

  if (activa === 'CAJA') {
    return (
      <Finanzas pestanas={verPagos ? pestanas : undefined} />
    );
  }
  // 10/12/2026 (dueño, con captura): la cabecera de Pagos la arma PagosEmpresa con título + pestañas a la
  // izquierda y tarjetas + «Nuevo pago» a la derecha, en una sola fila como Tesorería.
  return verPagos ? <PagosEmpresa pestanas={verCaja ? pestanas : undefined} /> : (
    <div className="vacio-sobrio m-6 font-mono"><CalendarClock size={32} />Solo los administradores ven los pagos de la empresa.</div>
  );
};
