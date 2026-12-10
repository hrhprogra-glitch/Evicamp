// src/layout/AlarmaPagos.tsx (10/12/2026, pedido del dueño)
// Alarma de Finanzas › Pagos: al abrir el sistema y cada 15 minutos revisa los pagos pendientes; si alguno está
// vencido, vence hoy o entra en sus «días de aviso», muestra este aviso con sonido y una notificación de Windows
// (en el .exe y en el navegador si se permite). «Recordar en 2 horas» lo pospone. Solo administradores.
// También actualiza el número de la campanita del menú (Finanzas).
import React, { useEffect, useRef, useState } from 'react';
import { BellRing, CalendarClock, Clock } from 'lucide-react';
import { supabase } from '../db/supabase';
import { tienePermiso, useEmpleado } from '../utils/permisos';
import { formatearMonto } from '../utils/formato';
import { avisoDePago, fechaCorta, fijarPagosConAviso, hoyPeru, necesitaAviso, tipoPago, type PagoEmpresa } from '../utils/pagosEmpresa';

const REVISAR_CADA_MS = 15 * 60 * 1000;
const POSPONER_MS = 2 * 60 * 60 * 1000;
const CLAVE_POSPUESTA = 'siumax_alarma_pagos_pospuesta';

const leerPospuesta = () => { try { return Number(localStorage.getItem(CLAVE_POSPUESTA) || 0); } catch { return 0; } };
const guardarPospuesta = (hasta: number) => { try { localStorage.setItem(CLAVE_POSPUESTA, String(hasta)); } catch { /* sin almacenamiento */ } };

export const AlarmaPagos: React.FC<{ onVerPagos: () => void }> = ({ onVerPagos }) => {
  const permisos = useEmpleado()?.permisos;
  const esAdmin = tienePermiso(permisos, 'gerencia_configuracion_sistema');
  const [avisos, setAvisos] = useState<PagoEmpresa[]>([]);
  const [visible, setVisible] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const ultimaFirma = useRef('');

  const sonar = () => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      if (!audioRef.current) audioRef.current = new Ctx();
      const ctx = audioRef.current;
      // Tres pitidos de alarma (sin archivo de sonido).
      [0, 0.32, 0.64].forEach((t) => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.type = 'square'; osc.frequency.value = 880;
        const inicio = ctx.currentTime + t;
        gain.gain.setValueAtTime(0.0001, inicio);
        gain.gain.exponentialRampToValueAtTime(0.18, inicio + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.22);
        osc.connect(gain).connect(ctx.destination);
        osc.start(inicio); osc.stop(inicio + 0.25);
      });
    } catch { /* el navegador puede bloquear el audio sin interacción previa */ }
  };

  const notificarWindows = (lista: PagoEmpresa[]) => {
    try {
      if (typeof Notification === 'undefined') return;
      const mandar = () => new Notification(`Pagos: ${lista.length} por atender`, {
        body: lista.slice(0, 4).map((p) => `${p.concepto} — ${avisoDePago(p).texto} — S/ ${formatearMonto(Number(p.monto))}`).join('\n'),
        tag: 'siumax-pagos',
      });
      if (Notification.permission === 'granted') mandar();
      else if (Notification.permission !== 'denied') void Notification.requestPermission().then((r) => { if (r === 'granted') mandar(); });
    } catch { /* sin notificaciones */ }
  };

  useEffect(() => {
    if (!esAdmin) { fijarPagosConAviso(0); return; }
    let vivo = true;
    const revisar = async () => {
      const limite = new Date(Date.now() + 61 * 86400000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from('pagos_empresa')
        .select('id, concepto, tipo, proveedor, monto, fecha_vencimiento, avisar_dias, estado, repetir')
        .eq('estado', 'PENDIENTE').lte('fecha_vencimiento', limite).order('fecha_vencimiento');
      if (!vivo || error || !data) return;
      const hoy = hoyPeru();
      const lista = (data as PagoEmpresa[]).filter((p) => necesitaAviso(p, hoy));
      fijarPagosConAviso(lista.length);
      setAvisos(lista);
      if (lista.length === 0) { setVisible(false); return; }
      const firma = `${hoy}|${lista.map((p) => p.id).join(',')}`;
      if (Date.now() < leerPospuesta() && firma === ultimaFirma.current) return;
      if (Date.now() < leerPospuesta()) return;
      ultimaFirma.current = firma;
      setVisible(true);
      sonar();
      notificarWindows(lista);
    };
    const primera = window.setTimeout(() => void revisar(), 4000);
    const intervalo = window.setInterval(() => void revisar(), REVISAR_CADA_MS);
    return () => { vivo = false; window.clearTimeout(primera); window.clearInterval(intervalo); };
  }, [esAdmin]);

  if (!esAdmin || !visible || avisos.length === 0) return null;
  const hoy = hoyPeru();
  const posponer = () => { guardarPospuesta(Date.now() + POSPONER_MS); setVisible(false); };

  return (
    <div id="alarma-pagos" role="alert" className="fixed bottom-4 right-4 z-[99998] w-[92vw] max-w-md font-mono bg-[var(--color-surface)] border-2 border-[var(--color-danger)] shadow-[6px_6px_0_0_var(--color-ink)]">
      <div className="flex items-center gap-2 px-4 py-3 bg-[var(--color-danger)] text-white">
        <BellRing size={18} className="shrink-0" />
        <p className="font-black uppercase tracking-wider text-sm">Pagos por atender ({avisos.length})</p>
      </div>
      <div className="max-h-64 overflow-y-auto custom-scrollbar divide-y divide-[var(--color-border)]">
        {avisos.map((p) => {
          const a = avisoDePago(p, hoy);
          return (
            <div key={p.id} className="px-4 py-2 flex items-center gap-3">
              <span className="text-lg shrink-0" aria-hidden="true">{tipoPago(p.tipo).icono}</span>
              <div className="min-w-0 flex-1">
                <p className="font-black text-xs uppercase text-[var(--color-ink)] truncate">{p.concepto}</p>
                <p className={`text-[11px] font-black uppercase ${a.nivel === 'PRONTO' ? 'text-amber-700' : 'text-[var(--color-danger)]'}`}>
                  {a.texto} · {fechaCorta(p.fecha_vencimiento)}
                </p>
              </div>
              <span className="font-black text-sm text-[var(--color-ink)] whitespace-nowrap">S/ {formatearMonto(Number(p.monto))}</span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 p-3 border-t-2 border-[var(--color-ink)] bg-[var(--color-bg)]">
        <button id="btn-alarma-ver-pagos" type="button" onClick={() => { posponer(); onVerPagos(); }}
          className="flex-1 h-10 flex items-center justify-center gap-1.5 bg-[var(--color-ink)] text-white font-black uppercase text-[11px] cursor-pointer hover:bg-[var(--color-accent)] hover:text-[var(--color-ink)]">
          <CalendarClock size={14} /> Ver pagos
        </button>
        <button id="btn-alarma-posponer" type="button" onClick={posponer}
          className="flex-1 h-10 flex items-center justify-center gap-1.5 border-2 border-[var(--color-ink)] font-black uppercase text-[11px] cursor-pointer hover:bg-[var(--color-ink)] hover:text-white">
          <Clock size={14} /> Recordar en 2 horas
        </button>
      </div>
    </div>
  );
};
