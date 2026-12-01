interface AppBackdropProps {
  variant: 'splash' | 'login' | 'workspace';
}

const BARBERSHOP_BG_PATH = '/assets/aistudio/906d8b97-a68c-4e5f-acfd-755913dd3585_49804784.png';

export function AppBackdrop({ variant }: AppBackdropProps) {
  const scrimClasses =
    variant === 'splash'
      ? 'bg-zinc-950/55 bg-gradient-to-b from-zinc-950/60 via-zinc-950/45 to-zinc-950/75'
      : variant === 'login'
        ? 'bg-zinc-950/58 bg-gradient-to-br from-zinc-950/70 via-zinc-950/45 to-zinc-950/78'
        : 'bg-zinc-950/84 backdrop-blur-[1px] bg-gradient-to-br from-zinc-950/88 via-zinc-950/80 to-zinc-950/90';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-zinc-950"
    >
      <img
        src={BARBERSHOP_BG_PATH}
        alt=""
        referrerPolicy="no-referrer"
        className={`w-full h-full object-cover object-center ${
          variant === 'workspace' ? 'opacity-45 scale-[1.02]' : 'opacity-85'
        }`}
      />
      <div className={`absolute inset-0 ${scrimClasses}`} />
    </div>
  );
}
