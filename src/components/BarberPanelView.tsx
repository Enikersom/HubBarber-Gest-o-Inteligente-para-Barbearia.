import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  QrCode,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  adjustLoyaltyAsOwner,
  createBarberAsOwner,
  createPromotionAsOwner,
  createServiceAsBarber,
  createWalkInAppointmentAsBarber,
  deleteBarberAsOwner,
  deletePromotionAsOwner,
  deleteServiceAsBarber,
  getTrialDaysRemaining,
  isUnitTrialExpired,
  loadBarberDashboardData,
  planMonthlyFee,
  requestUnitLicenseAsOwner,
  toggleBarberActiveAsOwner,
  togglePromotionActiveAsOwner,
  toggleServiceActiveAsBarber,
  updateAppointmentStatusAsBarber,
  updateUnitConfigAsOwner,
} from '../lib/firestoreRepo';
import {
  LIFETIME_PRICE_BRL,
  type Appointment,
  type AppointmentStatus,
  type AuthSession,
  type BarberProfile,
  type LoyaltyRecord,
  type PublicBarbershopUnit,
  type SaaSPlan,
  type ServiceCategory,
  type ServiceItem,
  type UnitPromotion,
} from '../types/hubbarber';
import {
  formatBRL,
  formatDateShortBR,
  formatPhoneDisplay,
  generateTimeSlots,
  maskPhoneInput,
  todayIsoDate,
} from '../lib/api';
import { ConfirmModal } from './ConfirmModal';
import { ImageWithFallback } from './ImageWithFallback';
import { QrCodeModal } from './QrCodeModal';

interface BarberPanelViewProps {
  session: AuthSession;
  onLogout: () => void | Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

type BarberTab = 'agenda' | 'servicos' | 'equipe' | 'fidelidade' | 'avisos' | 'config';

interface DashboardPayload {
  unit: PublicBarbershopUnit;
  services: ServiceItem[];
  barbers: BarberProfile[];
  appointments: Appointment[];
  loyalty: LoyaltyRecord[];
  promotions: UnitPromotion[];
}

export function BarberPanelView({ session, onLogout, onNotify }: BarberPanelViewProps) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<BarberTab>('agenda');

  // Agenda filters
  const [dateFilter, setDateFilter] = useState<string>(todayIsoDate());
  const [showAllDates, setShowAllDates] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // New walk-in appointment modal
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInServiceId, setWalkInServiceId] = useState('');
  const [walkInBarberId, setWalkInBarberId] = useState('');
  const [walkInDate, setWalkInDate] = useState(todayIsoDate());
  const [walkInTime, setWalkInTime] = useState('14:00');
  const [savingWalkIn, setSavingWalkIn] = useState(false);

  // Service form state
  const [srvName, setSrvName] = useState('');
  const [srvCategory, setSrvCategory] = useState<ServiceCategory>('Cabelo');
  const [srvPrice, setSrvPrice] = useState('50');
  const [srvDuration, setSrvDuration] = useState('45');
  const [savingSrv, setSavingSrv] = useState(false);

  // Barber form state
  const [brbName, setBrbName] = useState('');
  const [brbSpecialty, setBrbSpecialty] = useState('');
  const [brbCommission, setBrbCommission] = useState('50');
  const [savingBrb, setSavingBrb] = useState(false);

  // Unit config state
  const [cfgName, setCfgName] = useState('');
  const [cfgCity, setCfgCity] = useState('');
  const [cfgAddress, setCfgAddress] = useState('');
  const [cfgPhone, setCfgPhone] = useState('');
  const [cfgOpenHour, setCfgOpenHour] = useState('09:00');
  const [cfgCloseHour, setCfgCloseHour] = useState('20:00');
  const [cfgLoyaltyTarget, setCfgLoyaltyTarget] = useState('10');
  const [savingCfg, setSavingCfg] = useState(false);

  // Promotions form state
  const [promoTitle, setPromoTitle] = useState('');
  const [promoHighlight, setPromoHighlight] = useState('Promoção');
  const [promoMessage, setPromoMessage] = useState('');
  const [savingPromo, setSavingPromo] = useState(false);

  // Confirm delete modal
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [selectedRentalPlan, setSelectedRentalPlan] = useState<SaaSPlan>('Pro');
  const [requestingLicense, setRequestingLicense] = useState(false);
  const [showLicenseModal, setShowLicenseModal] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!session.unitId) return;
    try {
      const res = await loadBarberDashboardData(session.unitId, session.uid, session.email);
      setData(res);
      setSelectedRentalPlan(res.unit.requestedPlan ?? res.unit.plan);
      setWalkInServiceId((prev) => prev || res.services.find((s) => s.active)?.id || '');
      setWalkInBarberId((prev) => prev || res.barbers.find((b) => b.active)?.id || '');
      setCfgName(res.unit.name);
      setCfgCity(res.unit.city);
      setCfgAddress(res.unit.address);
      setCfgPhone(res.unit.phone);
      setCfgOpenHour(res.unit.openHour);
      setCfgCloseHour(res.unit.closeHour);
      setCfgLoyaltyTarget(String(res.unit.loyaltyTarget));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao carregar painel.';
      onNotify('error', message);
      if (
        message.includes('Acesso bloqueado') ||
        message.includes('permission-denied') ||
        message.includes('Missing or insufficient permissions')
      ) {
        await onLogout();
      }
    } finally {
      setLoading(false);
    }
  }, [session.unitId, session.uid, session.email, onNotify, onLogout]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const kpis = useMemo(() => {
    if (!data) {
      return { todayCount: 0, completedRevenue: 0, pendingCount: 0, loyaltyCount: 0 };
    }
    const today = todayIsoDate();
    const todayCount = data.appointments.filter((a) => a.date === today && a.status !== 'cancelled').length;
    const completedRevenue = data.appointments
      .filter((a) => a.status === 'completed')
      .reduce((sum, a) => sum + a.servicePrice, 0);
    const pendingCount = data.appointments.filter((a) => a.status === 'confirmed').length;
    const loyaltyCount = data.loyalty.length;
    return { todayCount, completedRevenue, pendingCount, loyaltyCount };
  }, [data]);

  const filteredAppointments = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.appointments.filter((apt) => {
      if (!showAllDates && dateFilter && apt.date !== dateFilter) return false;
      if (statusFilter !== 'all' && apt.status !== statusFilter) return false;
      if (q) {
        const matches =
          apt.clientName.toLowerCase().includes(q) ||
          apt.clientPhone.includes(q.replace(/\D/g, '')) ||
          apt.serviceName.toLowerCase().includes(q) ||
          apt.barberName.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [data, showAllDates, dateFilter, statusFilter, searchQuery]);

  const handleUpdateStatus = async (aptId: string, status: AppointmentStatus) => {
    if (!session.unitId) return;
    try {
      await updateAppointmentStatusAsBarber(session.unitId, aptId, status);
      onNotify(
        'success',
        status === 'completed' ? 'Atendimento concluído e ponto de fidelidade creditado.' : 'Status atualizado.'
      );
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar status.');
    }
  };

  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId) return;
    setSavingWalkIn(true);
    try {
      await createWalkInAppointmentAsBarber({
        unitId: session.unitId,
        serviceId: walkInServiceId,
        barberId: walkInBarberId,
        clientName: walkInName,
        clientPhone: walkInPhone,
        date: walkInDate,
        time: walkInTime,
      });
      onNotify('success', 'Novo encaixe adicionado à agenda.');
      setShowWalkInModal(false);
      setWalkInName('');
      setWalkInPhone('');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao criar encaixe.');
    } finally {
      setSavingWalkIn(false);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId) return;
    setSavingSrv(true);
    try {
      await createServiceAsBarber(session.unitId, {
        name: srvName,
        category: srvCategory,
        price: Number(srvPrice),
        durationMinutes: Number(srvDuration),
      });
      onNotify('success', 'Serviço cadastrado.');
      setSrvName('');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao cadastrar serviço.');
    } finally {
      setSavingSrv(false);
    }
  };

  const handleToggleService = async (srv: ServiceItem) => {
    if (!session.unitId) return;
    try {
      await toggleServiceActiveAsBarber(session.unitId, srv);
      onNotify('info', srv.active ? 'Serviço desativado.' : 'Serviço ativado.');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar serviço.');
    }
  };

  const handleCreateBarber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId) return;
    setSavingBrb(true);
    try {
      await createBarberAsOwner(session.unitId, {
        name: brbName,
        specialty: brbSpecialty,
        commissionRate: Number(brbCommission),
      });
      onNotify('success', 'Profissional adicionado à equipe.');
      setBrbName('');
      setBrbSpecialty('');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao adicionar profissional.');
    } finally {
      setSavingBrb(false);
    }
  };

  const handleToggleBarber = async (barber: BarberProfile) => {
    if (!session.unitId) return;
    try {
      await toggleBarberActiveAsOwner(session.unitId, barber);
      onNotify('info', barber.active ? 'Profissional inativado.' : 'Profissional reativado.');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar profissional.');
    }
  };

  const handleAdjustLoyalty = async (loyaltyKey: string, action: 'add' | 'redeem') => {
    if (!session.unitId || !data) return;
    try {
      await adjustLoyaltyAsOwner(session.unitId, loyaltyKey, action, data.unit.loyaltyTarget);
      onNotify('success', action === 'add' ? '+1 ponto adicionado.' : 'Prêmio de fidelidade resgatado.');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar fidelidade.');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId) return;
    setSavingCfg(true);
    try {
      await updateUnitConfigAsOwner(session.unitId, {
        name: cfgName,
        city: cfgCity,
        address: cfgAddress,
        phone: cfgPhone,
        openHour: cfgOpenHour,
        closeHour: cfgCloseHour,
        loyaltyTarget: Number(cfgLoyaltyTarget),
      });
      onNotify('success', 'Configurações da unidade salvas no Firestore.');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleCreatePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session.unitId) return;
    setSavingPromo(true);
    try {
      await createPromotionAsOwner(session.unitId, {
        title: promoTitle,
        highlight: promoHighlight,
        message: promoMessage,
      });
      onNotify('success', 'Aviso publicado no portal do cliente.');
      setPromoTitle('');
      setPromoMessage('');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao publicar aviso.');
    } finally {
      setSavingPromo(false);
    }
  };

  const handleTogglePromotion = async (promo: UnitPromotion) => {
    if (!session.unitId) return;
    try {
      await togglePromotionActiveAsOwner(session.unitId, promo);
      onNotify('info', promo.active ? 'Aviso pausado.' : 'Aviso ativado.');
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar aviso.');
    }
  };

  const runConfirmAction = async () => {
    if (!confirmAction) return;
    setConfirming(true);
    try {
      await confirmAction.onConfirm();
      setConfirmAction(null);
    } finally {
      setConfirming(false);
    }
  };

  const handleRequestLicense = async (licenseType: 'rental' | 'lifetime') => {
    if (!session.unitId) return;
    setRequestingLicense(true);
    try {
      await requestUnitLicenseAsOwner(
        session.unitId,
        licenseType,
        licenseType === 'rental' ? selectedRentalPlan : undefined
      );
      onNotify(
        'success',
        licenseType === 'lifetime'
          ? 'Solicitação de Compra Vitalícia (R$ 4.000,00) enviada ao Super Admin.'
          : `Solicitação de Aluguel (${selectedRentalPlan}) enviada ao Super Admin.`
      );
      setShowLicenseModal(false);
      await loadDashboard();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao enviar solicitação de licença.');
    } finally {
      setRequestingLicense(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="min-h-screen text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-300 bg-zinc-900/80 backdrop-blur-sm border border-zinc-800 px-5 py-3 rounded-xl">
          Carregando painel da barbearia...
        </p>
      </div>
    );
  }

  const trialExpired = isUnitTrialExpired(data.unit);
  const trialDaysLeft = getTrialDaysRemaining(data.unit);

  if (trialExpired) {
    return (
      <div className="min-h-screen flex flex-col text-zinc-100">
        <header className="h-16 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Hub<span className="text-amber-500">Barber</span>
            </span>
            <span className="text-zinc-600 hidden sm:inline">/</span>
            <span className="text-sm text-zinc-300 truncate hidden sm:inline">{data.unit.name}</span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-amber-400" />
            <span>Sair do Painel</span>
          </button>
        </header>

        <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-6">
          <section className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-500/20 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">
                  Teste Grátis de 20 Dias Encerrado — Acesso Bloqueado
                </h1>
                <p className="text-xs text-zinc-300 mt-0.5">
                  O período de avaliação de <strong>{data.unit.name}</strong> foi concluído em{' '}
                  {data.unit.trialEndsAt ? formatDateShortBR(data.unit.trialEndsAt) : 'hoje'}.
                </p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
              Para desbloquear sua agenda, catálogo e portal dos clientes automaticamente, escolha abaixo entre contratar o{' '}
              <strong className="text-white">Aluguel</strong> mensal ou adquirir o aplicativo definitivo via{' '}
              <strong className="text-amber-400">Compra Vitalícia ({formatBRL(LIFETIME_PRICE_BRL)})</strong>.
            </p>
          </section>

          {data.unit.requestedLicenseType && (
            <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
              <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-semibold text-amber-300">
                  Solicitação enviada:{' '}
                  {data.unit.requestedLicenseType === 'lifetime'
                    ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`
                    : `Aluguel — Plano ${data.unit.requestedPlan ?? data.unit.plan} (${formatBRL(
                        planMonthlyFee(data.unit.requestedPlan ?? data.unit.plan)
                      )}/mês)`}
                </p>
                <p className="text-zinc-300">
                  Assim que o pagamento for confirmado pelo Super Admin, o painel e o QR Code dos clientes serão liberados automaticamente.
                </p>
              </div>
            </section>
          )}

          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 backdrop-blur-sm p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  Assinatura Recorrente
                </span>
                <h2 className="text-xl font-bold text-white">Aluguel Mensal</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Mantenha sua barbearia ativa sem investimento inicial alto, com atualizações e suporte contínuos.
                </p>

                <div className="pt-2">
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Escolha o Plano de Aluguel
                  </label>
                  <select
                    value={selectedRentalPlan}
                    onChange={(e) => setSelectedRentalPlan(e.target.value as SaaSPlan)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="Starter">Starter — R$ 99,00 / mês</option>
                    <option value="Pro">Pro — R$ 189,00 / mês</option>
                    <option value="Enterprise">Enterprise — R$ 349,00 / mês</option>
                  </select>
                </div>

                <div className="pt-1">
                  <p className="text-2xl font-bold text-white font-mono tabular-nums">
                    {formatBRL(planMonthlyFee(selectedRentalPlan))}
                    <span className="text-xs font-sans font-normal text-zinc-400"> / mês</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={requestingLicense}
                onClick={() => handleRequestLicense('rental')}
                className="w-full py-3 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {requestingLicense ? 'Enviando...' : 'Solicitar Compra Aluguel'}
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/50 bg-zinc-900/80 backdrop-blur-sm p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                  <Crown className="w-3.5 h-3.5" />
                  Licença Definitiva
                </span>
                <h2 className="text-xl font-bold text-white">Compra Vitalícia</h2>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Adquira a licença definitiva do app para sua barbearia com pagamento único e zero mensalidades de aluguel.
                </p>

                <div className="pt-3">
                  <p className="text-3xl font-bold text-amber-400 font-mono tabular-nums">
                    {formatBRL(LIFETIME_PRICE_BRL)}
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">Pagamento único · Sem mensalidade recorrente</p>
                </div>
              </div>

              <button
                type="button"
                disabled={requestingLicense}
                onClick={() => handleRequestLicense('lifetime')}
                className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {requestingLicense
                  ? 'Enviando...'
                  : `Optar pela Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`}
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  const navItems: { id: BarberTab; label: string; icon: typeof Calendar }[] = [
    { id: 'agenda', label: 'Agenda', icon: Calendar },
    { id: 'servicos', label: 'Serviços', icon: Scissors },
    { id: 'equipe', label: 'Equipe', icon: Users },
    { id: 'fidelidade', label: 'Fidelidade', icon: Award },
    { id: 'avisos', label: 'Avisos & Promoções', icon: Megaphone },
    { id: 'config', label: 'Configurações', icon: Settings },
  ];

  const tabTitles: Record<BarberTab, string> = {
    agenda: 'Agenda de Atendimentos',
    servicos: 'Catálogo de Serviços',
    equipe: 'Equipe de Barbeiros',
    fidelidade: 'Programa de Fidelidade',
    avisos: 'Banner de Avisos e Promoções',
    config: 'Configurações da Unidade',
  };

  const walkInSlots = generateTimeSlots(data.unit.openHour, data.unit.closeHour, data.unit.slotIntervalMinutes);

  return (
    <div className="min-h-screen flex text-zinc-100">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="h-16 px-6 flex items-center border-b border-zinc-800">
          <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Hub<span className="text-amber-500">Barber</span>
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-zinc-800 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-zinc-200 truncate">{data.unit.name}</p>
            <p className="text-zinc-500 mt-0.5">
              {data.unit.licenseType === 'lifetime'
                ? 'Compra Vitalícia · Sem mensalidade'
                : data.unit.licenseType === 'trial'
                  ? `Teste Grátis · ${trialDaysLeft}d restante(s)`
                  : `Aluguel · Plano ${data.unit.plan}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-amber-400" />
            <span>Sair do Painel</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-bold text-white lg:hidden mr-2">HubBarber</span>
            <span className="text-zinc-400 hidden sm:inline truncate">{data.unit.name}</span>
            <span className="text-zinc-600 hidden sm:inline">/</span>
            <span className="font-semibold text-zinc-100 truncate">{tabTitles[activeTab]}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-amber-400" />
              <span>QR Code</span>
            </button>
            <button
              type="button"
              onClick={() => setShowWalkInModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Encaixe</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-amber-400" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        <div className="lg:hidden border-b border-zinc-800/80 px-4 py-2 flex items-center gap-1 overflow-x-auto bg-zinc-950/80 backdrop-blur-md">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id ? 'bg-amber-500 text-zinc-950 font-semibold' : 'text-zinc-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 p-6 space-y-6 max-w-6xl w-full mx-auto">
          {data.unit.licenseType === 'trial' && (
            <section className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="text-xs">
                  <p className="font-semibold text-amber-300">
                    Teste Grátis de 20 dias ativo — restam {trialDaysLeft} dia(s)
                  </p>
                  <p className="text-zinc-300 mt-0.5">
                    Após o término do teste, a unidade será bloqueada automaticamente até a compra do Aluguel ou Compra Vitalícia ({formatBRL(LIFETIME_PRICE_BRL)}).
                    {data.unit.requestedLicenseType && (
                      <span className="text-amber-300 font-medium">
                        {' '}
                        · Solicitação pendente:{' '}
                        {data.unit.requestedLicenseType === 'lifetime'
                          ? 'Compra Vitalícia'
                          : `Aluguel (${data.unit.requestedPlan ?? data.unit.plan})`}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLicenseModal(true)}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Aluguel ou Vitalícia
              </button>
            </section>
          )}

          <section className="grid grid-cols-2 lg:grid-cols-4 border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm divide-y lg:divide-y-0 lg:divide-x divide-zinc-800">
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Agendamentos Hoje</p>
              <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">{kpis.todayCount}</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Receita Concluída</p>
              <p className="text-2xl font-semibold text-emerald-400 font-mono tabular-nums mt-1">
                {formatBRL(kpis.completedRevenue)}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Confirmados Pendentes</p>
              <p className="text-2xl font-semibold text-amber-400 font-mono tabular-nums mt-1">{kpis.pendingCount}</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Clientes na Fidelidade</p>
              <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">{kpis.loyaltyCount}</p>
            </div>
          </section>

          {/* TAB: AGENDA */}
          {activeTab === 'agenda' && (
            <section className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllDates(false);
                        setDateFilter(todayIsoDate());
                      }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        !showAllDates && dateFilter === todayIsoDate()
                          ? 'bg-zinc-800 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Hoje
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAllDates(true)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        showAllDates ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Todos os dias
                    </button>
                  </div>

                  {!showAllDates && (
                    <input
                      type="date"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  )}

                  <div className="flex items-center gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'confirmed', label: 'Confirmados' },
                        { id: 'completed', label: 'Concluídos' },
                        { id: 'cancelled', label: 'Cancelados' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStatusFilter(st.id)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          statusFilter === st.id ? 'bg-amber-500 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative w-full md:w-64">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente, barbeiro..."
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              {filteredAppointments.length === 0 ? (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-10 text-center space-y-3">
                  <p className="text-sm text-zinc-300 font-medium">Nenhum agendamento encontrado para este filtro.</p>
                  <button
                    type="button"
                    onClick={() => setShowWalkInModal(true)}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Registrar Primeiro Encaixe
                  </button>
                </div>
              ) : (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                        <th className="py-3 px-4 font-medium">Data / Hora</th>
                        <th className="py-3 px-4 font-medium">Cliente</th>
                        <th className="py-3 px-4 font-medium">Serviço</th>
                        <th className="py-3 px-4 font-medium">Profissional</th>
                        <th className="py-3 px-4 font-medium text-right">Valor</th>
                        <th className="py-3 px-4 font-medium">Status</th>
                        <th className="py-3 px-4 font-medium text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/80 text-xs">
                      {filteredAppointments.map((apt) => {
                        const statusMeta =
                          apt.status === 'confirmed'
                            ? { label: 'Confirmado', cls: 'text-amber-400', Icon: Clock }
                            : apt.status === 'completed'
                              ? { label: 'Concluído', cls: 'text-emerald-400', Icon: CheckCircle2 }
                              : apt.status === 'no_show'
                                ? { label: 'Ausência', cls: 'text-red-400', Icon: XCircle }
                                : { label: 'Cancelado', cls: 'text-zinc-500', Icon: XCircle };
                        const StatusIcon = statusMeta.Icon;

                        return (
                          <tr key={apt.id} className="hover:bg-zinc-900/60 transition-colors">
                            <td className="py-3 px-4 font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                              {formatDateShortBR(apt.date)} · {apt.time}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-medium text-zinc-100">{apt.clientName}</p>
                              <p className="text-zinc-500 font-mono">{formatPhoneDisplay(apt.clientPhone)}</p>
                            </td>
                            <td className="py-3 px-4 text-zinc-200">
                              <p>{apt.serviceName}</p>
                              {apt.notes && <p className="text-zinc-500 truncate max-w-[200px]">{apt.notes}</p>}
                            </td>
                            <td className="py-3 px-4 text-zinc-300 whitespace-nowrap">{apt.barberName}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-zinc-100 whitespace-nowrap">
                              {apt.redeemedFreeCut ? 'Fidelidade' : formatBRL(apt.servicePrice)}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 font-medium ${statusMeta.cls}`}>
                                <StatusIcon className="w-3.5 h-3.5" />
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {apt.status === 'confirmed' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStatus(apt.id, 'completed')}
                                    className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-medium transition-colors cursor-pointer"
                                  >
                                    Concluir
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStatus(apt.id, 'no_show')}
                                    className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium transition-colors cursor-pointer"
                                  >
                                    Falta
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStatus(apt.id, 'cancelled')}
                                    className="px-2.5 py-1 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 font-medium transition-colors cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <span className="text-zinc-600">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB: SERVIÇOS */}
          {activeTab === 'servicos' && (
            <section className="space-y-6">
              <form
                onSubmit={handleCreateService}
                className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
              >
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Nome do Serviço</label>
                  <input
                    type="text"
                    required
                    value={srvName}
                    onChange={(e) => setSrvName(e.target.value)}
                    placeholder="Ex: Corte Degradê + Sobrancelha"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Categoria</label>
                  <select
                    value={srvCategory}
                    onChange={(e) => setSrvCategory(e.target.value as ServiceCategory)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="Cabelo">Cabelo</option>
                    <option value="Barba">Barba</option>
                    <option value="Combo">Combo</option>
                    <option value="Tratamento">Tratamento</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Preço (R$)</label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      required
                      value={srvPrice}
                      onChange={(e) => setSrvPrice(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Minutos</label>
                    <input
                      type="number"
                      min={5}
                      max={360}
                      step="5"
                      required
                      value={srvDuration}
                      onChange={(e) => setSrvDuration(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingSrv}
                  className="py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {savingSrv ? 'Salvando...' : 'Adicionar Serviço'}
                </button>
              </form>

              <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                      <th className="py-3 px-4 font-medium">Serviço</th>
                      <th className="py-3 px-4 font-medium">Categoria</th>
                      <th className="py-3 px-4 font-medium text-right">Duração</th>
                      <th className="py-3 px-4 font-medium text-right">Preço</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/80 text-xs">
                    {data.services.map((srv) => (
                      <tr key={srv.id} className="hover:bg-zinc-900/60">
                        <td className="py-3 px-4 font-medium text-zinc-100">{srv.name}</td>
                        <td className="py-3 px-4 text-zinc-400">{srv.category}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                          {srv.durationMinutes} min
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-white">
                          {formatBRL(srv.price)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={srv.active ? 'text-emerald-400 font-medium' : 'text-zinc-500'}>
                            {srv.active ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => handleToggleService(srv)}
                            className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium cursor-pointer"
                          >
                            {srv.active ? 'Pausar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: 'Excluir Serviço',
                                message: `Deseja remover "${srv.name}" do catálogo?`,
                                onConfirm: async () => {
                                  if (!session.unitId) return;
                                  await deleteServiceAsBarber(session.unitId, srv.id);
                                  onNotify('info', 'Serviço removido.');
                                  await loadDashboard();
                                },
                              })
                            }
                            aria-label={`Excluir ${srv.name}`}
                            className="p-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 inline-flex items-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB: EQUIPE */}
          {activeTab === 'equipe' && (
            <section className="space-y-6">
              <form
                onSubmit={handleCreateBarber}
                className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Nome do Barbeiro</label>
                  <input
                    type="text"
                    required
                    value={brbName}
                    onChange={(e) => setBrbName(e.target.value)}
                    placeholder="Ex: Matheus Souza"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Especialidade</label>
                  <input
                    type="text"
                    required
                    value={brbSpecialty}
                    onChange={(e) => setBrbSpecialty(e.target.value)}
                    placeholder="Ex: Degradê & Navalha"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Comissão (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={brbCommission}
                    onChange={(e) => setBrbCommission(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingBrb}
                  className="py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {savingBrb ? 'Adicionando...' : 'Adicionar Barbeiro'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {data.barbers.map((barber) => (
                  <div
                    key={barber.id}
                    className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5">
                      <ImageWithFallback
                        src={barber.avatarUrl}
                        alt={barber.name}
                        fallbackLabel={barber.name}
                        className="w-14 h-14 rounded-lg object-cover border border-zinc-800 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">{barber.name}</p>
                        <p className="text-xs text-zinc-400 truncate">{barber.specialty}</p>
                        <p className="text-xs text-zinc-500 font-mono tabular-nums mt-1">
                          Comissão {barber.commissionRate}% · {barber.active ? 'Ativo' : 'Inativo'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
                      <button
                        type="button"
                        onClick={() => handleToggleBarber(barber)}
                        className="text-xs font-medium text-zinc-300 hover:text-amber-400 transition-colors cursor-pointer"
                      >
                        {barber.active ? 'Inativar Profissional' : 'Reativar Profissional'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            title: 'Remover Profissional',
                            message: `Remover ${barber.name} da equipe desta unidade?`,
                            onConfirm: async () => {
                              if (!session.unitId) return;
                              await deleteBarberAsOwner(session.unitId, barber.id);
                              onNotify('info', 'Profissional removido.');
                              await loadDashboard();
                            },
                          })
                        }
                        aria-label={`Remover ${barber.name}`}
                        className="p-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* TAB: FIDELIDADE */}
          {activeTab === 'fidelidade' && (
            <section className="space-y-4">
              {data.loyalty.length === 0 ? (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-10 text-center text-sm text-zinc-300">
                  Nenhum cliente acumulou pontos de fidelidade ainda. Conclua agendamentos para pontuar automaticamente.
                </div>
              ) : (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                        <th className="py-3 px-4 font-medium">Cliente</th>
                        <th className="py-3 px-4 font-medium">WhatsApp</th>
                        <th className="py-3 px-4 font-medium text-right">Cortes Totais</th>
                        <th className="py-3 px-4 font-medium text-right">Saldo Atual</th>
                        <th className="py-3 px-4 font-medium text-right">Resgates</th>
                        <th className="py-3 px-4 font-medium text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/80 text-xs">
                      {data.loyalty.map((rec) => {
                        const ready = rec.points >= data.unit.loyaltyTarget;
                        return (
                          <tr key={rec.key} className="hover:bg-zinc-900/60">
                            <td className="py-3 px-4">
                              <p className="font-medium text-zinc-100">{rec.clientName}</p>
                              {(rec.clientEmail || rec.clientBirthDate || rec.clientInstagram || rec.clientPreferredStyle) && (
                                <p className="text-zinc-500 mt-0.5">
                                  {[
                                    rec.clientEmail,
                                    rec.clientBirthDate ? `Nasc. ${formatDateShortBR(rec.clientBirthDate)}` : null,
                                    rec.clientInstagram,
                                    rec.clientPreferredStyle ? `Estilo: ${rec.clientPreferredStyle}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-4 font-mono text-zinc-400">
                              {formatPhoneDisplay(rec.clientPhone)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                              {rec.totalCompletedCuts}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                              <span className={ready ? 'text-emerald-400' : 'text-amber-400'}>
                                {rec.points} / {data.unit.loyaltyTarget}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                              {rec.freeCutsRedeemed}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => handleAdjustLoyalty(rec.key, 'add')}
                                className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium cursor-pointer"
                              >
                                +1 Ponto
                              </button>
                              <button
                                type="button"
                                disabled={!ready}
                                onClick={() => handleAdjustLoyalty(rec.key, 'redeem')}
                                className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                Resgatar Prêmio
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB: AVISOS & PROMOÇÕES */}
          {activeTab === 'avisos' && (
            <section className="space-y-6">
              <form
                onSubmit={handleCreatePromotion}
                className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-5 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Tipo / Rótulo</label>
                    <select
                      value={promoHighlight}
                      onChange={(e) => setPromoHighlight(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    >
                      <option value="Promoção">Promoção</option>
                      <option value="Aviso">Aviso</option>
                      <option value="Fidelidade">Fidelidade</option>
                      <option value="Destaque">Destaque</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Título do Banner</label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={promoTitle}
                      onChange={(e) => setPromoTitle(e.target.value)}
                      placeholder="Ex: Terça do Degradê com 15% de desconto"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Mensagem para o Cliente</label>
                    <input
                      type="text"
                      required
                      maxLength={240}
                      value={promoMessage}
                      onChange={(e) => setPromoMessage(e.target.value)}
                      placeholder="Descreva os detalhes da promoção, horários especiais ou comunicados."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingPromo}
                    className="py-2.5 px-5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {savingPromo ? 'Publicando...' : 'Publicar no Banner'}
                  </button>
                </div>
              </form>

              {data.promotions.length === 0 ? (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-10 text-center text-sm text-zinc-300">
                  Nenhum aviso ou promoção cadastrado para esta unidade.
                </div>
              ) : (
                <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm divide-y divide-zinc-800/80">
                  {data.promotions.map((promo) => (
                    <div
                      key={promo.id}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className="font-semibold text-amber-400">{promo.highlight}</span>
                          <span className="text-zinc-600" aria-hidden="true">·</span>
                          <span className="font-semibold text-white text-sm">{promo.title}</span>
                          <span className="text-zinc-600" aria-hidden="true">·</span>
                          <span className={promo.active ? 'text-emerald-400 font-medium' : 'text-zinc-500'}>
                            {promo.active ? 'Visível para clientes' : 'Pausado'}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{promo.message}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePromotion(promo)}
                          className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium whitespace-nowrap cursor-pointer"
                        >
                          {promo.active ? 'Pausar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: 'Excluir Aviso',
                              message: `Remover "${promo.title}" do banner da barbearia?`,
                              onConfirm: async () => {
                                if (!session.unitId) return;
                                await deletePromotionAsOwner(session.unitId, promo.id);
                                onNotify('info', 'Aviso removido.');
                                await loadDashboard();
                              },
                            })
                          }
                          aria-label={`Excluir ${promo.title}`}
                          className="p-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB: CONFIGURAÇÕES */}
          {activeTab === 'config' && (
            <section className="max-w-2xl">
              <form
                onSubmit={handleSaveConfig}
                className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-6 space-y-4"
              >
                <h2 className="text-base font-semibold text-white">Dados da Barbearia</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Nome Fantasia</label>
                    <input
                      type="text"
                      required
                      value={cfgName}
                      onChange={(e) => setCfgName(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Cidade / UF</label>
                    <input
                      type="text"
                      required
                      value={cfgCity}
                      onChange={(e) => setCfgCity(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Endereço</label>
                    <input
                      type="text"
                      required
                      value={cfgAddress}
                      onChange={(e) => setCfgAddress(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">WhatsApp da Unidade</label>
                    <input
                      type="text"
                      required
                      value={cfgPhone}
                      onChange={(e) => setCfgPhone(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Abertura</label>
                    <input
                      type="time"
                      required
                      value={cfgOpenHour}
                      onChange={(e) => setCfgOpenHour(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Fechamento</label>
                    <input
                      type="time"
                      required
                      value={cfgCloseHour}
                      onChange={(e) => setCfgCloseHour(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Meta Fidelidade</label>
                    <input
                      type="number"
                      min={3}
                      max={30}
                      required
                      value={cfgLoyaltyTarget}
                      onChange={(e) => setCfgLoyaltyTarget(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-800 space-y-2">
                  <p className="text-xs text-zinc-400">
                    Conta Google proprietária vinculada:{' '}
                    <span className="text-zinc-200 font-mono">{data.unit.ownerEmail ?? session.email}</span>
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-zinc-400">
                      Licença atual:{' '}
                      <strong className="text-white">
                        {data.unit.licenseType === 'lifetime'
                          ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)} · Sem mensalidade)`
                          : data.unit.licenseType === 'trial'
                            ? `Teste Grátis 20 dias (${trialDaysLeft}d restante(s))`
                            : `Aluguel Mensal — Plano ${data.unit.plan} (${formatBRL(planMonthlyFee(data.unit.plan))}/mês)`}
                      </strong>
                    </span>
                    {data.unit.licenseType !== 'lifetime' && (
                      <button
                        type="button"
                        onClick={() => setShowLicenseModal(true)}
                        className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
                      >
                        Alterar / Optar pela Compra Vitalícia
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingCfg}
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingCfg ? 'Salvando...' : 'Salvar Alterações'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}
        </main>
      </div>

      {/* Modal: Novo Encaixe */}
      {showWalkInModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateWalkIn}
            className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Novo Encaixe / Balcão</h3>
              <button
                type="button"
                onClick={() => setShowWalkInModal(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Nome do Cliente</label>
                <input
                  type="text"
                  required
                  value={walkInName}
                  onChange={(e) => setWalkInName(e.target.value)}
                  placeholder="Ex: João Pedro"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">WhatsApp</label>
                <input
                  type="tel"
                  required
                  value={walkInPhone}
                  onChange={(e) => setWalkInPhone(maskPhoneInput(e.target.value))}
                  placeholder="(63) 99999-9999"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Serviço</label>
              <select
                value={walkInServiceId}
                onChange={(e) => setWalkInServiceId(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {data.services
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({formatBRL(s.price)})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Barbeiro</label>
              <select
                value={walkInBarberId}
                onChange={(e) => setWalkInBarberId(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {data.barbers
                  .filter((b) => b.active)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Data</label>
                <input
                  type="date"
                  required
                  value={walkInDate}
                  onChange={(e) => setWalkInDate(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Horário</label>
                <select
                  value={walkInTime}
                  onChange={(e) => setWalkInTime(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                >
                  {walkInSlots.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowWalkInModal(false)}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingWalkIn}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingWalkIn ? 'Salvando...' : 'Agendar Encaixe'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showLicenseModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Contratar Licença — Aluguel ou Vitalícia</h3>
                <p className="text-xs text-zinc-400 mt-0.5">{data.unit.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowLicenseModal(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-emerald-400">Assinatura Recorrente</p>
                  <h4 className="text-base font-bold text-white">Aluguel Mensal</h4>
                  <select
                    value={selectedRentalPlan}
                    onChange={(e) => setSelectedRentalPlan(e.target.value as SaaSPlan)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="Starter">Starter — R$ 99,00/mês</option>
                    <option value="Pro">Pro — R$ 189,00/mês</option>
                    <option value="Enterprise">Enterprise — R$ 349,00/mês</option>
                  </select>
                  <p className="text-lg font-bold text-white font-mono tabular-nums">
                    {formatBRL(planMonthlyFee(selectedRentalPlan))}
                    <span className="text-xs font-sans font-normal text-zinc-400">/mês</span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={requestingLicense}
                  onClick={() => handleRequestLicense('rental')}
                  className="w-full py-2.5 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {requestingLicense ? 'Enviando...' : 'Solicitar Compra Aluguel'}
                </button>
              </div>

              <div className="rounded-xl border border-amber-500/50 bg-amber-500/5 p-4 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-amber-400 inline-flex items-center gap-1">
                    <Crown className="w-3.5 h-3.5" />
                    Licença Definitiva
                  </p>
                  <h4 className="text-base font-bold text-white">Compra Vitalícia</h4>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Adquira o aplicativo de forma definitiva para sua barbearia, sem mensalidades.
                  </p>
                  <p className="text-xl font-bold text-amber-400 font-mono tabular-nums">
                    {formatBRL(LIFETIME_PRICE_BRL)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={requestingLicense}
                  onClick={() => handleRequestLicense('lifetime')}
                  className="w-full py-2.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {requestingLicense
                    ? 'Enviando...'
                    : `Optar pela Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmAction !== null}
        title={confirmAction?.title ?? ''}
        message={confirmAction?.message ?? ''}
        loading={confirming}
        onConfirm={runConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />

      <QrCodeModal
        open={showQrModal}
        unitId={data.unit.id}
        unitName={data.unit.name}
        onClose={() => setShowQrModal(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
