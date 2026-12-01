import { useEffect, useRef, useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  QrCode,
  ShieldCheck,
  Store,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import {
  authenticateBarbershopOwner,
  findUnitsByOwnerEmail,
  getTrialDaysRemaining,
  getUnitById,
  isAdminEmail,
  isUnitTrialExpired,
  listActivePromotions,
  loginExistingClient,
  registerClientViaQr,
  seedFirestoreIfEmpty,
} from '../lib/firestoreRepo';
import type { AuthSession, PublicBarbershopUnit, UnitPromotion, UserRole } from '../types/hubbarber';
import { maskPhoneInput } from '../lib/api';
import { PWAInstallButton } from './PWAInstallButton';

interface PortalEntryViewProps {
  units: PublicBarbershopUnit[];
  loadingUnits: boolean;
  onAuthenticated: (session: AuthSession) => void;
  onUnitsRefresh: () => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function PortalEntryView({
  units,
  loadingUnits,
  onAuthenticated,
  onUnitsRefresh,
  onNotify,
}: PortalEntryViewProps) {
  const [activeTab, setActiveTab] = useState<UserRole>('client');
  const authCardRef = useRef<HTMLDivElement | null>(null);

  // QR Code exclusive unit detection (?unit=<slug>)
  const [qrUnitId, setQrUnitId] = useState<string | null>(null);
  const [qrMode, setQrMode] = useState<'register' | 'login'>('register');
  const [unitPromotions, setUnitPromotions] = useState<UnitPromotion[]>([]);

  // Client restricted login state
  const [loginUnitOptions, setLoginUnitOptions] = useState<PublicBarbershopUnit[]>([]);
  const [selectedLoginUnitId, setSelectedLoginUnitId] = useState<string>('');
  const [submittingClientLogin, setSubmittingClientLogin] = useState(false);

  // Client QR registration state
  const [regName, setRegName] = useState<string>('');
  const [regPhone, setRegPhone] = useState<string>('');
  const [regBirthDate, setRegBirthDate] = useState<string>('');
  const [regInstagram, setRegInstagram] = useState<string>('');
  const [regPreferredStyle, setRegPreferredStyle] = useState<string>('');
  const [submittingClientReg, setSubmittingClientReg] = useState(false);

  // Barber owner state
  const [barberEmail, setBarberEmail] = useState<string>('');
  const [searchingBarberEmail, setSearchingBarberEmail] = useState(false);
  const [emailMatchedUnits, setEmailMatchedUnits] = useState<PublicBarbershopUnit[]>([]);
  const [emailLookupStatus, setEmailLookupStatus] = useState<'idle' | 'found' | 'not_found'>('idle');
  const [barberUnitId, setBarberUnitId] = useState<string>('barbearia-vikings');
  const [checkedUnit, setCheckedUnit] = useState<PublicBarbershopUnit | null>(null);
  const [checkingBarberStatus, setCheckingBarberStatus] = useState(false);
  const [submittingBarber, setSubmittingBarber] = useState(false);

  // Super Admin state
  const [submittingAdmin, setSubmittingAdmin] = useState(false);

  useEffect(() => {
    if (loadingUnits) return;
    const params = new URLSearchParams(window.location.search);
    const qrSlug = params.get('unit')?.trim().toLowerCase();
    if (!qrSlug) return;

    const matched = units.find((u) => u.id === qrSlug);
    if (matched) {
      setQrUnitId(matched.id);
      setQrMode('register');
      setActiveTab('client');
    } else {
      onNotify('error', 'A barbearia vinculada a este QR Code não foi encontrada ou está inativa.');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [units, loadingUnits, onNotify]);

  useEffect(() => {
    if (!qrUnitId) {
      setUnitPromotions([]);
      return;
    }
    let cancelled = false;
    listActivePromotions(qrUnitId)
      .then((promos) => {
        if (!cancelled) setUnitPromotions(promos);
      })
      .catch(() => {
        if (!cancelled) setUnitPromotions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [qrUnitId]);

  useEffect(() => {
    if (qrUnitId || activeTab !== 'barber') return;
    const clean = barberEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@') || clean.length < 5) {
      setEmailMatchedUnits([]);
      setEmailLookupStatus('idle');
      setSearchingBarberEmail(false);
      return;
    }

    let cancelled = false;
    setSearchingBarberEmail(true);
    const timer = window.setTimeout(() => {
      findUnitsByOwnerEmail(clean)
        .then((matched) => {
          if (cancelled) return;
          setEmailMatchedUnits(matched);
          if (matched.length > 0) {
            setEmailLookupStatus('found');
            setBarberUnitId((prev) =>
              matched.some((u) => u.id === prev) ? prev : matched[0].id
            );
            setCheckedUnit((prev) =>
              prev && matched.some((u) => u.id === prev.id) ? prev : matched[0]
            );
          } else {
            setEmailLookupStatus('not_found');
            setBarberUnitId('');
            setCheckedUnit(null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setEmailMatchedUnits([]);
            setEmailLookupStatus('not_found');
          }
        })
        .finally(() => {
          if (!cancelled) setSearchingBarberEmail(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [qrUnitId, activeTab, barberEmail]);

  useEffect(() => {
    if (qrUnitId || activeTab !== 'barber') return;
    const slug = barberUnitId.trim().toLowerCase();
    if (!slug) {
      setCheckedUnit(null);
      return;
    }
    let cancelled = false;
    setCheckingBarberStatus(true);
    const timer = window.setTimeout(() => {
      getUnitById(slug)
        .then((u) => {
          if (!cancelled) setCheckedUnit(u);
        })
        .catch(() => {
          if (!cancelled) setCheckedUnit(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingBarberStatus(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [qrUnitId, activeTab, barberUnitId]);

  const qrUnit = qrUnitId ? units.find((u) => u.id === qrUnitId) ?? null : null;

  const exitQrMode = (targetTab: UserRole = 'client') => {
    setQrUnitId(null);
    setUnitPromotions([]);
    setActiveTab(targetTab);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const focusLoginCard = () => {
    if (qrUnitId) {
      exitQrMode('client');
    }
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleClientGoogleLogin = async (forcedUnitId?: string) => {
    setSubmittingClientLogin(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const targetUnitId = forcedUnitId || (selectedLoginUnitId ? selectedLoginUnitId : undefined);
      const result = await loginExistingClient(cred.user, targetUnitId);

      if (result.requiresUnitSelection) {
        setLoginUnitOptions(result.units);
        if (result.units.length > 0) setSelectedLoginUnitId(result.units[0].id);
        onNotify('info', 'Selecione a barbearia que deseja acessar.');
        return;
      }

      onNotify('success', `Bem-vindo, ${result.session.clientName}.`);
      onAuthenticated(result.session);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Falha ao autenticar cliente.');
    } finally {
      setSubmittingClientLogin(false);
    }
  };

  const handleClientQrRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrUnit) return;
    if (regName.trim().length < 2) {
      onNotify('error', 'Informe seu nome completo.');
      return;
    }
    if (regPhone.replace(/\D/g, '').length < 10) {
      onNotify('error', 'Informe um WhatsApp válido com DDD.');
      return;
    }

    setSubmittingClientReg(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const session = await registerClientViaQr(qrUnit.id, cred.user, {
        name: regName,
        phone: regPhone,
        birthDate: regBirthDate,
        instagram: regInstagram,
        preferredStyle: regPreferredStyle,
      });
      onNotify('success', `Cadastro salvo no Firestore para ${qrUnit.name}.`);
      onAuthenticated(session);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Não foi possível concluir seu cadastro.');
    } finally {
      setSubmittingClientReg(false);
    }
  };

  const handleBarberGoogleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const typedEmail = barberEmail.trim().toLowerCase();
    let slug = barberUnitId.trim().toLowerCase();

    if (!slug && typedEmail && typedEmail.includes('@')) {
      const matched = await findUnitsByOwnerEmail(typedEmail);
      if (matched.length > 0) {
        slug = matched[0].id;
        setBarberUnitId(slug);
      }
    }

    if (!slug) {
      onNotify(
        'error',
        typedEmail
          ? 'Nenhuma barbearia autorizada encontrada para o e-mail informado.'
          : 'Informe o e-mail ou o ID da barbearia.'
      );
      return;
    }

    setSubmittingBarber(true);
    try {
      const targetUnit = checkedUnit && checkedUnit.id === slug ? checkedUnit : await getUnitById(slug);
      if (!targetUnit) {
        onNotify('error', 'Barbearia não encontrada. Verifique o ID (slug) informado.');
        return;
      }
      if (targetUnit.status === 'suspended') {
        onNotify('error', 'Esta unidade está suspensa pelo Admin Geral.');
        return;
      }
      if (!targetUnit.ownerAuthorized) {
        onNotify(
          'error',
          'Acesso bloqueado: esta barbearia ainda não possui e-mail autorizado pelo Admin Geral.'
        );
        return;
      }

      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified || !cred.user.email) {
        await signOut(auth).catch(() => undefined);
        throw new Error('Conta Google sem e-mail verificado no Firebase Authentication.');
      }

      const googleEmail = cred.user.email.trim().toLowerCase();
      if (typedEmail && googleEmail !== typedEmail) {
        await signOut(auth).catch(() => undefined);
        throw new Error(
          `A conta Google selecionada (${googleEmail}) não corresponde ao e-mail informado (${typedEmail}).`
        );
      }

      if (isAdminEmail(cred.user.email)) {
        const seeded = await seedFirestoreIfEmpty(cred.user);
        if (seeded) {
          await onUnitsRefresh();
        }
      }
      const session = await authenticateBarbershopOwner(slug, cred.user);
      await onUnitsRefresh();
      onNotify('success', `Painel de ${session.unitName} liberado.`);
      onAuthenticated(session);
    } catch (err) {
      await signOut(auth).catch(() => undefined);
      onNotify('error', err instanceof Error ? err.message : 'Falha ao autenticar barbearia.');
    } finally {
      setSubmittingBarber(false);
    }
  };

  const handleAdminGoogleLogin = async () => {
    setSubmittingAdmin(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified || !isAdminEmail(cred.user.email)) {
        await signOut(auth).catch(() => undefined);
        onNotify('error', 'Esta conta Google não possui permissão de Super Admin.');
        return;
      }
      await seedFirestoreIfEmpty(cred.user);
      await onUnitsRefresh();
      onNotify('success', 'Acesso Super Admin autorizado.');
      onAuthenticated({
        token: await cred.user.getIdToken(),
        uid: cred.user.uid,
        email: cred.user.email ?? '',
        role: 'superadmin',
      });
    } catch (err) {
      await signOut(auth).catch(() => undefined);
      onNotify('error', err instanceof Error ? err.message : 'Falha ao autenticar Super Admin.');
    } finally {
      setSubmittingAdmin(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col text-zinc-100">
      {/* Top Bar: 3 zones */}
      <header className="border-b border-zinc-800/70 bg-zinc-950/75 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              exitQrMode('client');
            }}
            className="inline-flex items-center gap-2.5 text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/Emblema_3D_HubBarber_com_Tesoura_e_Coroa_b50c97d5.png"
              alt="HubBarber"
              className="w-8 h-8 object-contain"
            />
            <span>
              Hub<span className="text-amber-500">Barber</span>
            </span>
          </a>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={focusLoginCard}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Área de Acesso
            </button>
          </div>
        </div>
      </header>

      {/* Main Centered Login + Compact Institutional Summary Below */}
      <main
        id="top"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col items-center justify-center"
      >
        <div ref={authCardRef} id="auth-card" className="w-full max-w-lg flex flex-col gap-4">
          <section className="bg-zinc-950/75 backdrop-blur-md border border-zinc-800/90 rounded-xl p-6 sm:p-8 space-y-6 shadow-2xl">
            {qrUnit ? (
              /* ==================== MODO QRCODE EXCLUSIVO ==================== */
              <>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-500 shrink-0">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-white leading-tight truncate">{qrUnit.name}</h2>
                    <p className="text-xs text-zinc-400 truncate">
                      Cadastro exclusivo via QR Code · {qrUnit.city}
                    </p>
                  </div>
                </div>

                {isUnitTrialExpired(qrUnit) ? (
                  <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 space-y-2.5">
                    <div className="flex items-center gap-2 text-red-400 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Período de teste encerrado</span>
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      O teste grátis de 20 dias desta barbearia foi concluído e o agendamento está temporariamente bloqueado até a contratação do Aluguel ou Compra Vitalícia.
                    </p>
                  </div>
                ) : (
                  <>
                {unitPromotions.length > 0 && (
                  <div className="border border-amber-500/30 bg-amber-500/5 rounded-lg p-3.5 flex items-start gap-3">
                    <Megaphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-amber-400">
                        {unitPromotions[0].highlight} · {unitPromotions[0].title}
                      </p>
                      <p className="text-xs text-zinc-300 leading-relaxed">{unitPromotions[0].message}</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-950 border border-zinc-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setQrMode('register')}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      qrMode === 'register'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Criar Cadastro
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrMode('login')}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      qrMode === 'login'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Já Tenho Cadastro
                  </button>
                </div>

                {qrMode === 'register' ? (
                  <form onSubmit={handleClientQrRegister} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Nome Completo *
                        </label>
                        <input
                          id="reg-name"
                          type="text"
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Ex: Carlos Eduardo"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-phone" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          WhatsApp *
                        </label>
                        <input
                          id="reg-phone"
                          type="tel"
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(maskPhoneInput(e.target.value))}
                          placeholder="(63) 99999-9999"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="reg-birthdate" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Data de Nascimento
                        </label>
                        <input
                          id="reg-birthdate"
                          type="date"
                          value={regBirthDate}
                          onChange={(e) => setRegBirthDate(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-instagram" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Instagram (opcional)
                        </label>
                        <input
                          id="reg-instagram"
                          type="text"
                          maxLength={60}
                          value={regInstagram}
                          onChange={(e) => setRegInstagram(e.target.value)}
                          placeholder="@seuperfil"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reg-style" className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Estilo Preferido
                      </label>
                      <select
                        id="reg-style"
                        value={regPreferredStyle}
                        onChange={(e) => setRegPreferredStyle(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="">A combinar na cadeira</option>
                        <option value="Degradê / Fade">Degradê / Fade</option>
                        <option value="Social / Clássico">Social / Clássico</option>
                        <option value="Tesoura / Longo">Tesoura / Longo</option>
                        <option value="Barba & Navalha">Barba & Navalha</option>
                        <option value="Undercut / Pompadour">Undercut / Pompadour</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={submittingClientReg}
                      className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <span>{submittingClientReg ? 'Conectando...' : 'Concluir Cadastro com Google'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Entre com a conta Google vinculada ao seu cadastro para agendar na <strong className="text-white">{qrUnit.name}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleClientGoogleLogin(qrUnit.id)}
                      disabled={submittingClientLogin}
                      className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <span>{submittingClientLogin ? 'Autenticando...' : `Entrar com Google em ${qrUnit.name}`}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                  </>
                )}

                <div className="pt-3 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
                  <button
                    type="button"
                    onClick={() => exitQrMode('client')}
                    className="text-zinc-400 hover:text-amber-400 transition-colors cursor-pointer"
                  >
                    Voltar ao login geral
                  </button>
                  <span>Agendamento em tempo real</span>
                </div>
              </>
            ) : (
              /* ==================== MODO ÁREA DE LOGIN RESTRITA ==================== */
              <>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-500 shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white leading-tight">Área de Login Restrita</h2>
                    <p className="text-xs text-zinc-400">Acesso protegido para clientes, barbearias e gestão</p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-950 border border-zinc-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setActiveTab('client')}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === 'client'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Cliente</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('barber')}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === 'barber'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>Barbearia</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('superadmin')}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === 'superadmin'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Super Admin</span>
                  </button>
                </div>

                {/* 1. CLIENTE */}
                {activeTab === 'client' && (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5">
                      <QrCode className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        <strong className="text-amber-400">Primeiro acesso?</strong> Aponte a câmera do celular para o{' '}
                        <strong className="text-white">QR Code</strong> na recepção da sua barbearia para vincular seu perfil.
                      </p>
                    </div>

                    {loginUnitOptions.length > 1 && (
                      <div>
                        <label htmlFor="login-cli-unit" className="block text-xs font-medium text-amber-400 mb-1.5">
                          Selecione a Barbearia
                        </label>
                        <select
                          id="login-cli-unit"
                          value={selectedLoginUnitId}
                          onChange={(e) => setSelectedLoginUnitId(e.target.value)}
                          className="w-full bg-zinc-950 border border-amber-500/50 rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-amber-500 focus:outline-none"
                        >
                          {loginUnitOptions.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} — {u.city}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleClientGoogleLogin()}
                      disabled={submittingClientLogin}
                      className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <span>{submittingClientLogin ? 'Autenticando...' : 'Entrar com Google (Cliente)'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* 2. BARBEARIA */}
                {activeTab === 'barber' && (
                  <form onSubmit={handleBarberGoogleLogin} className="space-y-4">
                    <div className="space-y-3">
                      <div>
                        <label htmlFor="barber-owner-email" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          E-mail (busca automática da barbearia)
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="barber-owner-email"
                            type="email"
                            value={barberEmail}
                            onChange={(e) => setBarberEmail(e.target.value)}
                            placeholder="ex: seuemail@gmail.com"
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-9 pr-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                          />
                        </div>
                        {searchingBarberEmail ? (
                          <p className="text-[11px] text-zinc-400 mt-1">
                            Buscando barbearia cadastrada para este e-mail...
                          </p>
                        ) : emailLookupStatus === 'found' && emailMatchedUnits.length === 1 ? (
                          <p className="text-[11px] text-emerald-400 mt-1">
                            Localizada automaticamente: {emailMatchedUnits[0].name} ({emailMatchedUnits[0].id})
                          </p>
                        ) : emailLookupStatus === 'found' && emailMatchedUnits.length > 1 ? (
                          <p className="text-[11px] text-emerald-400 mt-1">
                            {emailMatchedUnits.length} barbearias localizadas para este e-mail.
                          </p>
                        ) : emailLookupStatus === 'not_found' ? (
                          <p className="text-[11px] text-red-400 mt-1">
                            Nenhuma barbearia autorizada encontrada para este e-mail.
                          </p>
                        ) : null}
                      </div>

                      <div>
                        <label htmlFor="barber-unit-select" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Unidade Cadastrada
                        </label>
                        <select
                          id="barber-unit-select"
                          value={
                            (emailMatchedUnits.length > 0 ? emailMatchedUnits : units).some(
                              (u) => u.id === barberUnitId
                            )
                              ? barberUnitId
                              : ''
                          }
                          onChange={(e) => {
                            if (e.target.value) setBarberUnitId(e.target.value);
                          }}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-amber-500 focus:outline-none"
                        >
                          <option value="">Selecionar da lista ou digitar slug abaixo</option>
                          {(emailMatchedUnits.length > 0 ? emailMatchedUnits : units).map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.id})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="barber-unit-id" className="block text-xs font-medium text-zinc-300 mb-1.5">
                          ID da Barbearia (Slug)
                        </label>
                        <input
                          id="barber-unit-id"
                          type="text"
                          required
                          value={barberUnitId}
                          onChange={(e) => setBarberUnitId(e.target.value.toLowerCase())}
                          placeholder="ex: barbearia-vikings"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-white font-mono placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {checkingBarberStatus || searchingBarberEmail ? (
                      <p className="text-xs text-zinc-400">Verificando status da unidade...</p>
                    ) : barberEmail.trim().length > 0 && emailLookupStatus === 'not_found' ? (
                      <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30">
                        <p className="text-xs text-red-300 leading-relaxed font-medium">
                          Acesso bloqueado: este e-mail não possui barbearia cadastrada pelo Admin Geral.
                        </p>
                      </div>
                    ) : units.length === 0 ? (
                      <p className="text-xs text-amber-400 leading-relaxed">
                        Nenhuma unidade no banco ainda. Entre no Super Admin uma vez para inicializar as barbearias ou cadastrar a primeira unidade.
                      </p>
                    ) : !checkedUnit ? (
                      <p className="text-xs text-red-400">Unidade não encontrada. Confira o e-mail, o slug ou cadastre via Super Admin.</p>
                    ) : checkedUnit.status === 'suspended' ? (
                      <p className="text-xs text-red-400">Esta unidade está suspensa pelo Super Admin.</p>
                    ) : !checkedUnit.ownerAuthorized ? (
                      <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30">
                        <p className="text-xs text-red-300 leading-relaxed font-medium">
                          Acesso bloqueado: o Admin Geral ainda não cadastrou um e-mail autorizado para esta barbearia.
                        </p>
                      </div>
                    ) : isUnitTrialExpired(checkedUnit) ? (
                      <p className="text-xs text-amber-400 leading-relaxed">
                        O teste grátis de 20 dias de <strong>{checkedUnit.name}</strong> expirou e o sistema foi bloqueado. Entre com o Google autorizado para solicitar Aluguel ou Compra Vitalícia (R$ 4.000,00).
                      </p>
                    ) : !checkedUnit.ownerUid ? (
                      <p className="text-xs text-amber-400 leading-relaxed">
                        Acesso restrito para <strong>{checkedUnit.name}</strong>
                        {checkedUnit.licenseType === 'trial'
                          ? ` (Teste grátis: ${getTrialDaysRemaining(checkedUnit)} dia(s) restante(s))`
                          : checkedUnit.licenseType === 'lifetime'
                            ? ' (Compra Vitalícia ativa)'
                            : ' (Aluguel ativo)'}
                        : somente o e-mail Google previamente cadastrado pelo Admin Geral tem permissão para entrar e vincular a conta no Firebase Authentication.
                      </p>
                    ) : (
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Unidade vinculada no Firebase Authentication
                        {checkedUnit.licenseType === 'trial'
                          ? ` · Teste grátis ativo (${getTrialDaysRemaining(checkedUnit)} dia(s) restante(s)).`
                          : checkedUnit.licenseType === 'lifetime'
                            ? ' · Licença Compra Vitalícia ativa.'
                            : ' · Assinatura Aluguel ativa.'}{' '}
                        Entre com a conta Google autorizada pelo Admin Geral.
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={
                        submittingBarber ||
                        checkingBarberStatus ||
                        searchingBarberEmail ||
                        (barberEmail.trim().length > 0 && emailLookupStatus !== 'found') ||
                        !checkedUnit ||
                        checkedUnit.status === 'suspended' ||
                        !checkedUnit.ownerAuthorized
                      }
                      className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{submittingBarber ? 'Validando...' : 'Acessar Painel com Google'}</span>
                    </button>
                  </form>
                )}

                {/* 3. SUPER ADMIN */}
                {activeTab === 'superadmin' && (
                  <div className="space-y-4">
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Acesso exclusivo e travado para a conta Super Admin geral autorizada (<span className="text-zinc-200 font-mono">enikersom2020@gmail.com</span>).
                    </p>
                    <button
                      type="button"
                      onClick={handleAdminGoogleLogin}
                      disabled={submittingAdmin}
                      className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{submittingAdmin ? 'Verificando...' : 'Entrar no Controle SaaS com Google'}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Compact Institutional Block Below Login Card */}
          <section className="rounded-xl border border-amber-500/20 bg-zinc-950/65 backdrop-blur-md px-5 py-4 text-center space-y-1.5 shadow-lg">
            <p className="text-[11px] font-medium text-amber-400 tracking-wide">
              Plataforma Multi-Unidades · Agendamento e Fidelidade
            </p>
            <h1 className="text-sm sm:text-base font-semibold text-white leading-snug [text-wrap:balance]">
              Agendamento preciso e gestão SaaS para barbearias de alto padrão
            </h1>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Acesso exclusivo via QR Code da sua barbearia. Controle de horários em tempo real, promoções rotativas e cartão fidelidade integrado.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
