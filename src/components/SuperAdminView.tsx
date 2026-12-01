import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Crown,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  PauseCircle,
  Plus,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  createUnitAsAdmin,
  deleteUnitAsAdmin,
  getTrialDaysRemaining,
  isAdminEmail,
  isUnitTrialExpired,
  loadAdminOverviewData,
  planMonthlyFee,
  setUnitOwnerEmailAsAdmin,
  updateUnitAsAdmin,
} from '../lib/firestoreRepo';
import {
  LIFETIME_PRICE_BRL,
  type AdminBarbershopUnit,
  type AuthSession,
  type LicenseType,
  type SaaSPlan,
} from '../types/hubbarber';
import { formatBRL, maskPhoneInput } from '../lib/api';
import { ConfirmModal } from './ConfirmModal';
import { QrCodeModal } from './QrCodeModal';

interface SuperAdminViewProps {
  session: AuthSession;
  onLogout: () => void;
  onUnitsChanged: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

interface AdminOverviewResponse {
  units: AdminBarbershopUnit[];
  metrics: {
    totalUnits: number;
    activeUnits: number;
    expiredTrialUnits: number;
    mrr: number;
    lifetimeRevenue: number;
    totalAppointments: number;
    platformGmv: number;
  };
}

export function SuperAdminView({
  session,
  onLogout,
  onUnitsChanged,
  onNotify,
}: SuperAdminViewProps) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'suspended'>('all');
  const [search, setSearch] = useState('');

  // Create unit modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlan, setNewPlan] = useState<SaaSPlan>('Pro');
  const [newLicenseType, setNewLicenseType] = useState<LicenseType>('trial');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [creating, setCreating] = useState(false);

  // License modal
  const [licenseModalTarget, setLicenseModalTarget] = useState<AdminBarbershopUnit | null>(null);
  const [licensePlanInput, setLicensePlanInput] = useState<SaaSPlan>('Pro');
  const [savingLicense, setSavingLicense] = useState(false);

  // Owner email authorization modal
  const [ownerModalTarget, setOwnerModalTarget] = useState<AdminBarbershopUnit | null>(null);
  const [ownerEmailInput, setOwnerEmailInput] = useState('');
  const [savingOwnerEmail, setSavingOwnerEmail] = useState(false);

  // Confirm modals
  const [deleteTarget, setDeleteTarget] = useState<AdminBarbershopUnit | null>(null);
  const [deleting, setDeleting] = useState(false);

  // QR Code modal
  const [qrTarget, setQrTarget] = useState<AdminBarbershopUnit | null>(null);

  const authorizedAdmin =
    isAdminEmail(session.email) && isAdminEmail(auth.currentUser?.email);

  const loadOverview = useCallback(async () => {
    if (!auth.currentUser || !isAdminEmail(auth.currentUser.email)) {
      setLoading(false);
      return;
    }
    try {
      const res = await loadAdminOverviewData(auth.currentUser);
      setData(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao carregar contratos.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!authorizedAdmin) {
      onNotify('error', 'Acesso restrito exclusivamente ao administrador geral.');
      onLogout();
      return;
    }
    void loadOverview();
  }, [authorizedAdmin, loadOverview, onLogout, onNotify]);

  const filteredUnits = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.units.filter((u) => {
      const expired = u.status === 'active' && isUnitTrialExpired(u);
      if (statusFilter === 'active' && (u.status !== 'active' || expired)) return false;
      if (statusFilter === 'expired' && !expired) return false;
      if (statusFilter === 'suspended' && u.status !== 'suspended') return false;
      if (q) {
        return (
          u.name.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q) ||
          u.city.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data, statusFilter, search]);

  const suggestSlug = (name: string) => {
    return name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await createUnitAsAdmin({
        id: newSlug,
        name: newName,
        city: newCity,
        address: newAddress,
        phone: newPhone,
        plan: newPlan,
        licenseType: newLicenseType,
        ownerEmail: newOwnerEmail,
      });
      onNotify(
        'success',
        newLicenseType === 'trial'
          ? `Barbearia "${newName}" cadastrada com teste grátis de 20 dias.`
          : `Barbearia "${newName}" provisionada no Firestore.`
      );
      setShowCreateModal(false);
      setNewName('');
      setNewSlug('');
      setNewCity('');
      setNewAddress('');
      setNewPhone('');
      setNewLicenseType('trial');
      setNewOwnerEmail('');
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao cadastrar barbearia.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleUnitStatus = async (unit: AdminBarbershopUnit) => {
    const nextStatus = unit.status === 'active' ? 'suspended' : 'active';
    try {
      await updateUnitAsAdmin(unit.id, { status: nextStatus });
      onNotify(
        'info',
        nextStatus === 'active' ? `${unit.name} reativada.` : `${unit.name} suspensa.`
      );
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao alterar status.');
    }
  };

  const handleChangePlan = async (unit: AdminBarbershopUnit, plan: SaaSPlan) => {
    try {
      await updateUnitAsAdmin(unit.id, { plan });
      onNotify('success', `Plano de ${unit.name} alterado para ${plan}.`);
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao alterar plano.');
    }
  };

  const openLicenseModal = (unit: AdminBarbershopUnit) => {
    setLicenseModalTarget(unit);
    setLicensePlanInput(unit.requestedPlan ?? unit.plan);
  };

  const handleLicenseAction = async (
    action: 'activate_rental' | 'activate_lifetime' | 'start_trial' | 'expire_trial_now'
  ) => {
    if (!licenseModalTarget) return;
    setSavingLicense(true);
    try {
      await updateUnitAsAdmin(licenseModalTarget.id, {
        plan: action === 'activate_rental' ? licensePlanInput : undefined,
        licenseAction: action,
      });
      const label =
        action === 'activate_rental'
          ? `Aluguel (${licensePlanInput}) liberado para ${licenseModalTarget.name}.`
          : action === 'activate_lifetime'
            ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)}) liberada para ${licenseModalTarget.name}.`
            : action === 'start_trial'
              ? `Teste grátis de 20 dias iniciado para ${licenseModalTarget.name}.`
              : `Teste de ${licenseModalTarget.name} expirado e bloqueado automaticamente.`;
      onNotify('success', label);
      setLicenseModalTarget(null);
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao atualizar licença.');
    } finally {
      setSavingLicense(false);
    }
  };

  const openOwnerModal = (unit: AdminBarbershopUnit) => {
    setOwnerModalTarget(unit);
    setOwnerEmailInput(unit.ownerEmail ?? '');
  };

  const handleSaveOwnerEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerModalTarget) return;
    const trimmed = ownerEmailInput.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      onNotify('error', 'Informe um e-mail Google válido para o dono da barbearia.');
      return;
    }
    setSavingOwnerEmail(true);
    try {
      await setUnitOwnerEmailAsAdmin(ownerModalTarget.id, trimmed);
      onNotify(
        'success',
        `Acesso de "${ownerModalTarget.name}" liberado exclusivamente para ${trimmed}.`
      );
      setOwnerModalTarget(null);
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao salvar e-mail do dono.');
    } finally {
      setSavingOwnerEmail(false);
    }
  };

  const handleRevokeOwnerEmail = async () => {
    if (!ownerModalTarget) return;
    setSavingOwnerEmail(true);
    try {
      await setUnitOwnerEmailAsAdmin(ownerModalTarget.id, null);
      onNotify(
        'info',
        `Acesso do proprietário de "${ownerModalTarget.name}" revogado. Nenhum dono pode entrar até novo cadastro.`
      );
      setOwnerModalTarget(null);
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao revogar acesso.');
    } finally {
      setSavingOwnerEmail(false);
    }
  };

  const handleDeleteUnit = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteUnitAsAdmin(deleteTarget.id);
      onNotify('info', `Unidade ${deleteTarget.name} removida do Firestore.`);
      setDeleteTarget(null);
      onUnitsChanged();
      await loadOverview();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao excluir unidade.');
    } finally {
      setDeleting(false);
    }
  };

  if (!authorizedAdmin) {
    return null;
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-300 bg-zinc-900/80 backdrop-blur-sm border border-zinc-800 px-5 py-3 rounded-xl">
          Carregando controle SaaS...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex text-zinc-100">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="h-16 px-6 flex items-center border-b border-zinc-800">
          <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Hub<span className="text-amber-500">Barber</span>
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          <button
            type="button"
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold bg-amber-500 text-zinc-950 whitespace-nowrap shrink-0"
          >
            <Building2 className="w-4 h-4 shrink-0" />
            <span>Contratos SaaS</span>
          </button>
        </nav>

        <div className="p-4 border-t border-zinc-800 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-zinc-200">Super Admin</p>
            <p className="text-zinc-500 mt-0.5 truncate">{session.email}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-amber-400" />
            <span>Sair do Super Admin</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-bold text-white lg:hidden mr-2">HubBarber</span>
            <span className="text-zinc-400 hidden sm:inline">Plataforma SaaS</span>
            <span className="text-zinc-600 hidden sm:inline">/</span>
            <span className="font-semibold text-zinc-100 truncate">Gestão de Contratos e Unidades</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Barbearia</span>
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

        <main className="flex-1 p-6 space-y-6 max-w-6xl w-full mx-auto">
          <section className="grid grid-cols-2 lg:grid-cols-5 border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm divide-y lg:divide-y-0 lg:divide-x divide-zinc-800">
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Unidades Ativas</p>
              <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
                {data.metrics.activeUnits} / {data.metrics.totalUnits}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">MRR (Aluguel)</p>
              <p className="text-2xl font-semibold text-emerald-400 font-mono tabular-nums mt-1">
                {formatBRL(data.metrics.mrr)}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Compra Vitalícia</p>
              <p className="text-2xl font-semibold text-amber-400 font-mono tabular-nums mt-1">
                {formatBRL(data.metrics.lifetimeRevenue)}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">Testes Expirados</p>
              <p className="text-2xl font-semibold text-red-400 font-mono tabular-nums mt-1">
                {data.metrics.expiredTrialUnits}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-zinc-400">GMV Concluído</p>
              <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
                {formatBRL(data.metrics.platformGmv)}
              </p>
            </div>
          </section>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-900/85 backdrop-blur-sm border border-zinc-800 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'active', label: 'Ativas' },
                  { id: 'expired', label: 'Teste Expirado' },
                  { id: 'suspended', label: 'Suspensas' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, slug ou cidade..."
                className="w-full bg-zinc-900/85 backdrop-blur-sm border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredUnits.length === 0 ? (
            <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm p-10 text-center space-y-3">
              <p className="text-sm text-zinc-300">Nenhuma unidade encontrada.</p>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Cadastrar Nova Barbearia
              </button>
            </div>
          ) : (
            <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/75 backdrop-blur-sm overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                    <th className="py-3 px-4 font-medium">Barbearia / Slug</th>
                    <th className="py-3 px-4 font-medium">Plano</th>
                    <th className="py-3 px-4 font-medium text-right">Cobrança</th>
                    <th className="py-3 px-4 font-medium text-right">Reservas</th>
                    <th className="py-3 px-4 font-medium text-right">Receita</th>
                    <th className="py-3 px-4 font-medium">Licença & Status</th>
                    <th className="py-3 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 text-xs">
                  {filteredUnits.map((unit) => {
                    const expired = unit.status === 'active' && isUnitTrialExpired(unit);
                    const daysLeft = getTrialDaysRemaining(unit);

                    return (
                    <tr key={unit.id} className="hover:bg-zinc-900/60">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-zinc-100">{unit.name}</p>
                        <p className="text-zinc-500 font-mono">
                          {unit.id} · {unit.city}
                          {!unit.ownerEmail
                            ? ' · Bloqueada (sem e-mail cadastrado pelo Admin Geral)'
                            : unit.ownerUid
                              ? ` · Autenticado no Firebase Auth: ${unit.ownerEmail}`
                              : ` · E-mail autorizado: ${unit.ownerEmail} (Aguardando 1º login no Firebase Auth)`}
                        </p>
                        {unit.requestedLicenseType && (
                          <p className="text-amber-400 font-medium mt-0.5">
                            Solicitação:{' '}
                            {unit.requestedLicenseType === 'lifetime'
                              ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`
                              : `Aluguel — ${unit.requestedPlan ?? unit.plan}`}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Plano de ${unit.name}`}
                          value={unit.plan}
                          disabled={unit.licenseType === 'lifetime'}
                          onChange={(e) => handleChangePlan(unit, e.target.value as SaaSPlan)}
                          className="bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                        >
                          <option value="Starter">Starter</option>
                          <option value="Pro">Pro</option>
                          <option value="Enterprise">Enterprise</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                        {unit.licenseType === 'lifetime'
                          ? `${formatBRL(unit.lifetimePaidAmount || LIFETIME_PRICE_BRL)} (Vitalícia)`
                          : unit.licenseType === 'trial'
                            ? `${formatBRL(0)} (Teste)`
                            : `${formatBRL(unit.monthlyFee)}/mês`}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                        {unit.appointmentsCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                        {formatBRL(unit.completedRevenue)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {unit.status === 'suspended' ? (
                          <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                            <PauseCircle className="w-3.5 h-3.5" />
                            Suspensa
                          </span>
                        ) : expired ? (
                          <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                            <Lock className="w-3.5 h-3.5" />
                            Expirada (Bloqueada)
                          </span>
                        ) : unit.licenseType === 'trial' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            Teste Grátis · {daysLeft}d
                          </span>
                        ) : unit.licenseType === 'lifetime' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
                            <Crown className="w-3.5 h-3.5" />
                            Vitalícia
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aluguel Ativo
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openLicenseModal(unit)}
                          title="Gerenciar teste grátis, Aluguel ou Compra Vitalícia"
                          className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Licença</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openOwnerModal(unit)}
                          title="Cadastrar ou alterar e-mail do dono"
                          className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>{unit.ownerEmail ? 'Dono' : 'Autorizar'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrTarget(unit)}
                          title="Gerar QR Code exclusivo"
                          className="p-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-amber-400 inline-flex items-center cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUnitStatus(unit)}
                          className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium cursor-pointer"
                        >
                          {unit.status === 'active' ? 'Suspender' : 'Reativar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(unit)}
                          title="Excluir unidade"
                          className="p-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-400 inline-flex items-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {/* Modal: Nova Barbearia */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateUnit}
            className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Provisionar Nova Barbearia</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Nome da Barbearia</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewName(val);
                    setNewSlug(suggestSlug(val));
                  }}
                  placeholder="Ex: Barbearia Imperial"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">ID (Slug único)</label>
                <input
                  type="text"
                  required
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value.toLowerCase())}
                  placeholder="barbearia-imperial"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Cidade / UF</label>
                <input
                  type="text"
                  required
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="Ex: Curitiba, PR"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(maskPhoneInput(e.target.value))}
                  placeholder="(41) 99999-9999"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Endereço</label>
              <input
                type="text"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="Av. Batel, 1200"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Licença Inicial</label>
                <select
                  value={newLicenseType}
                  onChange={(e) => setNewLicenseType(e.target.value as LicenseType)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="trial">Teste Grátis — 20 dias (padrão)</option>
                  <option value="rental">Aluguel (Mensalidade imediata)</option>
                  <option value="lifetime">Compra Vitalícia — R$ 4.000,00</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  {newLicenseType === 'lifetime' ? 'Valor Compra Vitalícia' : 'Plano de Referência (Aluguel)'}
                </label>
                {newLicenseType === 'lifetime' ? (
                  <div className="w-full bg-zinc-950 border border-amber-500/40 rounded-lg px-3 py-2 text-sm text-amber-400 font-mono">
                    {formatBRL(LIFETIME_PRICE_BRL)} (único)
                  </div>
                ) : (
                  <select
                    value={newPlan}
                    onChange={(e) => setNewPlan(e.target.value as SaaSPlan)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                  >
                    <option value="Starter">Starter — R$ 99/mês</option>
                    <option value="Pro">Pro — R$ 189/mês</option>
                    <option value="Enterprise">Enterprise — R$ 349/mês</option>
                  </select>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                E-mail Google do Dono (obrigatório para liberar login)
              </label>
              <input
                type="email"
                value={newOwnerEmail}
                onChange={(e) => setNewOwnerEmail(e.target.value)}
                placeholder="dono@gmail.com"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
              <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
                Sem este e-mail cadastrado, a barbearia fica bloqueada. No primeiro login com Google, o e-mail verificado é salvo e vinculado no Firebase Authentication.
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Provisionando...' : 'Criar Unidade'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Gerenciar Licença (Teste 20d / Aluguel / Compra Vitalícia) */}
      {licenseModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Gerenciar Licença da Unidade</h3>
                <p className="text-xs text-zinc-400 mt-0.5">{licenseModalTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setLicenseModalTarget(null)}
                className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5 text-xs space-y-1">
              <p className="text-zinc-400">
                Status atual:{' '}
                <strong className="text-white">
                  {licenseModalTarget.licenseType === 'lifetime'
                    ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`
                    : licenseModalTarget.licenseType === 'rental'
                      ? `Aluguel Ativo (${licenseModalTarget.plan} · ${formatBRL(licenseModalTarget.monthlyFee)}/mês)`
                      : isUnitTrialExpired(licenseModalTarget)
                        ? 'Teste Grátis de 20 dias EXPIRADO (Bloqueado)'
                        : `Teste Grátis (${getTrialDaysRemaining(licenseModalTarget)} dia(s) restante(s))`}
                </strong>
              </p>
              {licenseModalTarget.requestedLicenseType && (
                <p className="text-amber-400 font-medium">
                  Solicitação do barbeiro:{' '}
                  {licenseModalTarget.requestedLicenseType === 'lifetime'
                    ? `Compra Vitalícia (${formatBRL(LIFETIME_PRICE_BRL)})`
                    : `Aluguel (${licenseModalTarget.requestedPlan ?? licenseModalTarget.plan})`}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs text-zinc-300">Plano para liberação de Aluguel</label>
              <div className="flex gap-2">
                <select
                  value={licensePlanInput}
                  onChange={(e) => setLicensePlanInput(e.target.value as SaaSPlan)}
                  className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="Starter">Starter — R$ 99/mês</option>
                  <option value="Pro">Pro — R$ 189/mês</option>
                  <option value="Enterprise">Enterprise — R$ 349/mês</option>
                </select>
                <button
                  type="button"
                  disabled={savingLicense}
                  onClick={() => handleLicenseAction('activate_rental')}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Liberar Aluguel ({formatBRL(planMonthlyFee(licensePlanInput))})
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-2.5">
              <button
                type="button"
                disabled={savingLicense}
                onClick={() => handleLicenseAction('activate_lifetime')}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Crown className="w-4 h-4" />
                <span>Liberar Compra Vitalícia ({formatBRL(LIFETIME_PRICE_BRL)})</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={savingLicense}
                  onClick={() => handleLicenseAction('start_trial')}
                  className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Iniciar Teste 20 Dias
                </button>
                <button
                  type="button"
                  disabled={savingLicense}
                  onClick={() => handleLicenseAction('expire_trial_now')}
                  className="py-2 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Expirar Teste Agora
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Autorizar / Alterar E-mail do Proprietário */}
      {ownerModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveOwnerEmail}
            className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Autorizar Dono da Barbearia</h3>
                <p className="text-xs text-zinc-400 mt-0.5">{ownerModalTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setOwnerModalTarget(null)}
                className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Sem um e-mail cadastrado aqui pelo Admin Geral, ninguém entra no painel desta barbearia. O e-mail autorizado é salvo na lista de acesso e validado/gravado no Firebase Authentication no login Google do proprietário. Ao alterar ou revogar o e-mail, qualquer acesso anterior é bloqueado imediatamente.
            </p>

            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">E-mail Google do Proprietário</label>
              <input
                type="email"
                required
                value={ownerEmailInput}
                onChange={(e) => setOwnerEmailInput(e.target.value)}
                placeholder="proprietario@gmail.com"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {ownerModalTarget.ownerEmail ? (
                <button
                  type="button"
                  onClick={handleRevokeOwnerEmail}
                  disabled={savingOwnerEmail}
                  className="px-3 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  Revogar Acesso
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOwnerModalTarget(null)}
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingOwnerEmail}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingOwnerEmail ? 'Salvando...' : 'Autorizar E-mail'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="Excluir Barbearia"
        message={
          deleteTarget
            ? `Tem certeza que deseja excluir permanentemente "${deleteTarget.name}" (${deleteTarget.id}) e todos os seus agendamentos?`
            : ''
        }
        confirmLabel="Excluir Unidade"
        loading={deleting}
        onConfirm={handleDeleteUnit}
        onCancel={() => setDeleteTarget(null)}
      />

      <QrCodeModal
        open={qrTarget !== null}
        unitId={qrTarget?.id ?? ''}
        unitName={qrTarget?.name ?? ''}
        onClose={() => setQrTarget(null)}
        onNotify={onNotify}
      />
    </div>
  );
}
