import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Calendar, CheckCircle2, Clock, Gift, Lock, LogOut, MapPin, Megaphone, Phone, XCircle } from 'lucide-react';
import {
  bookClientAppointment,
  cancelClientAppointment,
  isUnitTrialExpired,
  listOccupiedSlots,
  loadClientPortalData,
} from '../lib/firestoreRepo';
import type {
  Appointment,
  AuthSession,
  BarberProfile,
  LoyaltyRecord,
  OccupiedSlot,
  PublicBarbershopUnit,
  ServiceCategory,
  ServiceItem,
  UnitPromotion,
} from '../types/hubbarber';
import {
  addDaysIsoDate,
  formatBRL,
  formatDateShortBR,
  formatPhoneDisplay,
  generateTimeSlots,
  todayIsoDate,
} from '../lib/api';
import { ConfirmModal } from './ConfirmModal';
import { ImageWithFallback } from './ImageWithFallback';

interface ClientPortalViewProps {
  session: AuthSession;
  onLogout: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

interface PortalPayload {
  unit: PublicBarbershopUnit;
  services: ServiceItem[];
  barbers: BarberProfile[];
  loyalty: LoyaltyRecord;
  appointments: Appointment[];
  promotions: UnitPromotion[];
}

export function ClientPortalView({ session, onLogout, onNotify }: ClientPortalViewProps) {
  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<'Todos' | ServiceCategory>('Todos');

  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedBarberId, setSelectedBarberId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(todayIsoDate());
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [redeemFreeCut, setRedeemFreeCut] = useState(false);

  const [occupiedSlots, setOccupiedSlots] = useState<OccupiedSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadPortal = useCallback(async () => {
    if (!session.unitId) return;
    setLoading(true);
    try {
      const res = await loadClientPortalData(session.unitId, session.uid);
      setData(res);
      setSelectedServiceId((prev) => prev || res.services[0]?.id || '');
      setSelectedBarberId((prev) => prev || res.barbers[0]?.id || '');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao carregar portal.');
    } finally {
      setLoading(false);
    }
  }, [session.unitId, session.uid, onNotify]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const loadOccupiedSlots = useCallback(async () => {
    if (!session.unitId || !selectedDate) return;
    setLoadingSlots(true);
    try {
      const occupied = await listOccupiedSlots(session.unitId, selectedDate);
      setOccupiedSlots(occupied);
    } catch {
      setOccupiedSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [session.unitId, selectedDate]);

  useEffect(() => {
    void loadOccupiedSlots();
  }, [loadOccupiedSlots]);

  const filteredServices = useMemo(() => {
    if (!data) return [];
    if (activeCategory === 'Todos') return data.services;
    return data.services.filter((s) => s.category === activeCategory);
  }, [data, activeCategory]);

  const selectedService = useMemo(
    () => data?.services.find((s) => s.id === selectedServiceId) ?? null,
    [data, selectedServiceId]
  );

  const selectedBarber = useMemo(
    () => data?.barbers.find((b) => b.id === selectedBarberId) ?? null,
    [data, selectedBarberId]
  );

  const allSlots = useMemo(() => {
    if (!data) return [];
    return generateTimeSlots(data.unit.openHour, data.unit.closeHour, data.unit.slotIntervalMinutes);
  }, [data]);

  const occupiedForSelectedBarber = useMemo(() => {
    const set = new Set<string>();
    for (const o of occupiedSlots) {
      if (o.barberId === selectedBarberId) set.add(o.time);
    }
    return set;
  }, [occupiedSlots, selectedBarberId]);

  const quickDates = useMemo(() => {
    const labels = ['Hoje', 'Amanhã'];
    return [0, 1, 2, 3, 4].map((offset) => {
      const iso = addDaysIsoDate(offset);
      return {
        iso,
        label: labels[offset] ?? formatDateShortBR(iso).slice(0, 5),
      };
    });
  }, []);

  const canRedeemFreeCut = Boolean(data && data.loyalty.points >= data.unit.loyaltyTarget);

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId || !selectedServiceId || !selectedBarberId || !selectedDate || !selectedTime) {
      onNotify('error', 'Selecione serviço, barbeiro, data e horário para confirmar.');
      return;
    }
    setSubmittingBooking(true);
    try {
      await bookClientAppointment({
        unitId: session.unitId,
        uid: session.uid,
        clientName: session.clientName ?? 'Cliente',
        clientPhone: session.clientPhone ?? '',
        serviceId: selectedServiceId,
        barberId: selectedBarberId,
        date: selectedDate,
        time: selectedTime,
        notes,
        redeemFreeCut: canRedeemFreeCut && redeemFreeCut,
      });
      onNotify('success', 'Agendamento confirmado com sucesso no Firestore.');
      setSelectedTime('');
      setNotes('');
      setRedeemFreeCut(false);
      await Promise.all([loadPortal(), loadOccupiedSlots()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Não foi possível agendar.');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !session.unitId) return;
    setCancelling(true);
    try {
      await cancelClientAppointment(session.unitId, cancelTarget.id);
      onNotify('info', 'Agendamento cancelado.');
      setCancelTarget(null);
      await Promise.all([loadPortal(), loadOccupiedSlots()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao cancelar.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-300">Carregando portal de agendamento...</p>
      </div>
    );
  }

  if (isUnitTrialExpired(data.unit)) {
    return (
      <div className="min-h-screen text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-zinc-900/85 backdrop-blur-md border border-zinc-800 rounded-xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-400 mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-white">{data.unit.name}</h1>
          <p className="text-xs text-zinc-300 leading-relaxed">
            O período de teste grátis de 20 dias desta barbearia foi encerrado e os agendamentos estão temporariamente bloqueados aguardando a liberação da licença.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2.5 px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold cursor-pointer"
          >
            Voltar ao Início
          </button>
        </div>
      </div>
    );
  }

  const loyaltyPct = Math.min(100, Math.round((data.loyalty.points / data.unit.loyaltyTarget) * 100));

  return (
    <div className="min-h-screen flex flex-col text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Hub<span className="text-amber-500">Barber</span>
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400">
            <a href="#servicos" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Serviços
            </a>
            <a href="#profissionais" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Profissionais
            </a>
            <a href="#horarios" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Horários
            </a>
            <a href="#meus-agendamentos" className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0">
              Meus Horários
            </a>
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-amber-400" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-8">
          <section className="bg-zinc-900/80 backdrop-blur-sm border border-zinc-800 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-zinc-400">
                Olá, <span className="text-zinc-200 font-medium">{session.clientName}</span> · {formatPhoneDisplay(session.clientPhone ?? '')}
                {session.clientInstagram ? ` · ${session.clientInstagram}` : ''}
                {session.clientPreferredStyle ? ` · Estilo: ${session.clientPreferredStyle}` : ''}
              </p>
              <h1 className="text-2xl font-bold text-white">{data.unit.name}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-400" />
                  {data.unit.address} · {data.unit.city}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <Phone className="w-3.5 h-3.5 text-amber-400" />
                  {data.unit.phone}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  {data.unit.openHour} – {data.unit.closeHour}
                </span>
              </div>
            </div>
          </section>

          {data.promotions && data.promotions.length > 0 && (
            <section
              aria-label="Avisos e promoções da barbearia"
              className="border border-amber-500/30 bg-zinc-900/70 rounded-xl divide-y divide-zinc-800/80 overflow-hidden"
            >
              {data.promotions.map((promo) => (
                <div key={promo.id} className="px-5 py-4 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0 mt-0.5">
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="font-semibold text-amber-400">{promo.highlight}</span>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <h2 className="font-semibold text-white">{promo.title}</h2>
                    </div>
                    <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">{promo.message}</p>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Step 1: Services */}
          <section id="servicos" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">01. Escolha o Serviço</h2>
                <p className="text-xs text-zinc-400">Selecione o atendimento desejado</p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg overflow-x-auto">
                {(['Todos', 'Cabelo', 'Barba', 'Combo', 'Tratamento'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeCategory === cat
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredServices.length === 0 ? (
              <div className="border border-zinc-800 rounded-xl p-6 text-center text-sm text-zinc-400">
                Nenhum serviço disponível nesta categoria.
              </div>
            ) : (
              <div className="border border-zinc-800 rounded-xl divide-y divide-zinc-800 bg-zinc-900/75 backdrop-blur-sm overflow-hidden">
                {filteredServices.map((srv) => {
                  const selected = srv.id === selectedServiceId;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setSelectedServiceId(srv.id)}
                      className={`w-full text-left px-5 py-4 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                        selected ? 'bg-amber-500/10' : 'hover:bg-zinc-900'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className={`font-semibold text-sm ${selected ? 'text-amber-400' : 'text-zinc-100'}`}>
                            {srv.name}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {srv.category} · <span className="font-mono tabular-nums">{srv.durationMinutes} min</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums text-sm font-semibold text-white">
                          {formatBRL(srv.price)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 2: Barbers */}
          <section id="profissionais" className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">02. Escolha o Profissional</h2>
              <p className="text-xs text-zinc-400">Barbeiros disponíveis nesta unidade</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {data.barbers.map((barber) => {
                const selected = barber.id === selectedBarberId;
                return (
                  <button
                    key={barber.id}
                    type="button"
                    onClick={() => {
                      setSelectedBarberId(barber.id);
                      setSelectedTime('');
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors flex items-center gap-3.5 cursor-pointer ${
                      selected
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
                    }`}
                  >
                    <ImageWithFallback
                      src={barber.avatarUrl}
                      alt={barber.name}
                      fallbackLabel={barber.name}
                      className="w-12 h-12 rounded-lg object-cover shrink-0 border border-zinc-800"
                    />
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold truncate ${selected ? 'text-amber-400' : 'text-white'}`}>
                        {barber.name}
                      </p>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">{barber.specialty}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 3: Date & Time */}
          <section id="horarios" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">03. Data e Horário</h2>
                <p className="text-xs text-zinc-400">
                  Agenda em tempo real para {selectedBarber?.name ?? 'o profissional'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-zinc-400" />
                <input
                  type="date"
                  min={todayIsoDate()}
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    setSelectedTime('');
                  }}
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {quickDates.map((d) => (
                <button
                  key={d.iso}
                  type="button"
                  onClick={() => {
                    setSelectedDate(d.iso);
                    setSelectedTime('');
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedDate === d.iso
                      ? 'bg-amber-500 text-zinc-950 border-amber-500 font-semibold'
                      : 'bg-zinc-900/60 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {loadingSlots ? (
              <p className="text-xs text-zinc-400 py-4">Consultando horários disponíveis...</p>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                {allSlots.map((slot) => {
                  const isBusy = occupiedForSelectedBarber.has(slot);
                  const isSelected = selectedTime === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setSelectedTime(slot)}
                      className={`py-2.5 px-2 rounded-lg text-xs font-mono tabular-nums border transition-colors ${
                        isBusy
                          ? 'bg-zinc-950 border-zinc-900 text-zinc-600 line-through cursor-not-allowed'
                          : isSelected
                            ? 'bg-amber-500 border-amber-500 text-zinc-950 font-semibold cursor-pointer'
                            : 'bg-zinc-900/60 border-zinc-800 text-zinc-200 hover:border-amber-500/60 cursor-pointer'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <label htmlFor="client-notes" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Observações (opcional)
              </label>
              <input
                id="client-notes"
                type="text"
                maxLength={240}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  session.clientPreferredStyle
                    ? `Preferência registrada: ${session.clientPreferredStyle}. Adicione detalhes extras...`
                    : 'Ex: Degradê navalhado na lateral, topo na tesoura'
                }
                className="w-full bg-zinc-900/70 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          <div className="bg-zinc-900/85 backdrop-blur-sm border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Award className="w-5 h-5 text-amber-400" />
                <h2 className="text-sm font-semibold text-white">Cartão Fidelidade</h2>
              </div>
              <span className="font-mono tabular-nums text-sm font-semibold text-amber-400">
                {data.loyalty.points} / {data.unit.loyaltyTarget} cortes
              </span>
            </div>

            <div className="w-full h-2 bg-zinc-950 rounded-full overflow-hidden border border-zinc-800">
              <div
                className="h-full bg-amber-500 transition-all duration-200"
                style={{ width: `${loyaltyPct}%` }}
              />
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {Array.from({ length: data.unit.loyaltyTarget }).map((_, idx) => {
                const filled = idx < data.loyalty.points;
                return (
                  <div
                    key={idx}
                    className={`h-7 rounded-md border flex items-center justify-center text-xs font-mono tabular-nums ${
                      filled
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 font-semibold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-600'
                    }`}
                  >
                    {idx + 1}
                  </div>
                );
              })}
            </div>

            {canRedeemFreeCut ? (
              <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 cursor-pointer">
                <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium">
                  <Gift className="w-4 h-4 shrink-0" />
                  <span>Corte grátis disponível! Aplicar neste agendamento</span>
                </div>
                <input
                  type="checkbox"
                  checked={redeemFreeCut}
                  onChange={(e) => setRedeemFreeCut(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
            ) : (
              <p className="text-xs text-zinc-400">
                Complete {data.unit.loyaltyTarget} cortes concluídos para ganhar 1 corte gratuito.
              </p>
            )}
          </div>

          <form onSubmit={handleBookAppointment} className="bg-zinc-900/85 backdrop-blur-sm border border-zinc-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Resumo do Agendamento</h2>

            <div className="space-y-2.5 text-xs border-y border-zinc-800 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Serviço</span>
                <span className="text-zinc-100 font-medium text-right truncate">
                  {selectedService?.name ?? 'Não selecionado'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Profissional</span>
                <span className="text-zinc-100 font-medium">{selectedBarber?.name ?? 'Não selecionado'}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Data e Hora</span>
                <span className="text-zinc-100 font-mono tabular-nums">
                  {formatDateShortBR(selectedDate)} · {selectedTime || '--:--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-zinc-400">Total</span>
                <span className="text-base font-bold font-mono tabular-nums text-amber-400">
                  {canRedeemFreeCut && redeemFreeCut
                    ? 'R$ 0,00 (Fidelidade)'
                    : formatBRL(selectedService?.price ?? 0)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingBooking || !selectedServiceId || !selectedBarberId || !selectedTime}
              className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submittingBooking ? 'Confirmando...' : 'Confirmar Agendamento'}
            </button>
          </form>

          <section id="meus-agendamentos" className="bg-zinc-900/80 backdrop-blur-sm border border-zinc-800 rounded-xl p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-white">Meus Horários</h2>

            {data.appointments.length === 0 ? (
              <p className="text-xs text-zinc-400 py-2">
                Você ainda não possui agendamentos nesta barbearia.
              </p>
            ) : (
              <div className="divide-y divide-zinc-800">
                {data.appointments.map((apt) => {
                  const statusLabel =
                    apt.status === 'confirmed'
                      ? 'Confirmado'
                      : apt.status === 'completed'
                        ? 'Concluído'
                        : apt.status === 'cancelled'
                          ? 'Cancelado'
                          : 'Ausência';

                  const statusColor =
                    apt.status === 'confirmed'
                      ? 'text-amber-400'
                      : apt.status === 'completed'
                        ? 'text-emerald-400'
                        : 'text-zinc-500';

                  return (
                    <div key={apt.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-100 truncate">{apt.serviceName}</span>
                        <span className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${statusColor}`}>
                          {apt.status === 'completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : apt.status === 'cancelled' ? (
                            <XCircle className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {statusLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        <span className="font-mono tabular-nums">
                          {formatDateShortBR(apt.date)} · {apt.time} · {apt.barberName}
                        </span>
                        <span className="font-mono tabular-nums text-zinc-300">
                          {apt.redeemedFreeCut ? 'Grátis' : formatBRL(apt.servicePrice)}
                        </span>
                      </div>
                      {apt.status === 'confirmed' && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setCancelTarget(apt)}
                            className="text-xs text-red-400 hover:text-red-300 font-medium transition-colors cursor-pointer"
                          >
                            Cancelar horário
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </main>

      <ConfirmModal
        open={cancelTarget !== null}
        title="Cancelar Agendamento"
        message={
          cancelTarget
            ? `Deseja cancelar o horário de ${cancelTarget.serviceName} em ${formatDateShortBR(cancelTarget.date)} às ${cancelTarget.time}?`
            : ''
        }
        confirmLabel="Sim, Cancelar"
        cancelLabel="Manter Horário"
        loading={cancelling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
