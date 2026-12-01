import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock } from 'lucide-react';
import { AppBackdrop } from './AppBackdrop';

const SPLASH_DURATION_MS = 5000; // 5 segundos

interface SplashScreenProps {
  onFinish: () => void;
}

export function SplashScreen({ onFinish }: SplashScreenProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const onFinishRef = useRef(onFinish);
  const finishedRef = useRef(false);

  onFinishRef.current = onFinish;

  const triggerFinish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinishRef.current();
  };

  useEffect(() => {
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed >= SPLASH_DURATION_MS) {
        setElapsedMs(SPLASH_DURATION_MS);
        triggerFinish();
        return;
      }
      setElapsedMs(elapsed);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        triggerFinish();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const secondsLeft = Math.ceil(Math.max(0, SPLASH_DURATION_MS - elapsedMs) / 1000);
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const elapsedPercent = Math.min(100, (elapsedMs / SPLASH_DURATION_MS) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6 overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Tela de boas-vindas HubBarber"
    >
      <AppBackdrop variant="splash" />

      {/* Brilho sutil atrás do emblema */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[420px] h-[420px] rounded-full bg-amber-500/15 blur-3xl z-10"
      />

      <div className="relative z-10 max-w-md w-full flex flex-col items-center text-center space-y-6 bg-zinc-950/45 backdrop-blur-sm border border-amber-500/20 rounded-2xl p-6 sm:p-8 shadow-2xl">
        <div className="w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
          <img
            src="/assets/aistudio/Emblema_3D_HubBarber_com_Tesoura_e_Coroa_b50c97d5.png"
            alt="Emblema HubBarber"
            className="w-full h-full object-contain drop-shadow-[0_18px_40px_rgba(245,158,11,0.28)]"
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-400">
            Gestão &amp; Agendamento SaaS
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Bem-vindo ao Hub<span className="text-amber-500">Barber</span>
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-sm mx-auto">
            Plataforma completa para barbearias, agendamento via QR Code e fidelidade em tempo real.
          </p>
        </div>

        <div className="w-full max-w-xs space-y-2.5">
          <div className="flex items-center justify-between text-xs text-zinc-400 font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Tela inicial</span>
            </span>
            <span className="text-amber-400 font-semibold">{formattedTime}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-amber-500"
              style={{ width: `${Math.max(2, elapsedPercent)}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={triggerFinish}
          className="px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors inline-flex items-center gap-2 shadow-lg shadow-amber-500/20 cursor-pointer"
        >
          <span>Entrar no App</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
