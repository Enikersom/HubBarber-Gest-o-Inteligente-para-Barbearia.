import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  LIFETIME_PRICE_BRL,
  TRIAL_DAYS,
  type AdminBarbershopUnit,
  type Appointment,
  type AppointmentStatus,
  type AuthSession,
  type BarberProfile,
  type LicenseType,
  type LoyaltyRecord,
  type OccupiedSlot,
  type PublicBarbershopUnit,
  type SaaSPlan,
  type ServiceCategory,
  type ServiceItem,
  type UnitPromotion,
  type UnitStatus,
  type UserProfileDoc,
} from '../types/hubbarber';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'enikersom2020@gmail.com';

export function isAdminEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export function planMonthlyFee(plan: SaaSPlan): number {
  if (plan === 'Enterprise') return 349;
  if (plan === 'Pro') return 189;
  return 99;
}

export function isUnitTrialExpired(
  unit: Pick<PublicBarbershopUnit, 'licenseType' | 'trialEndsAt'>
): boolean {
  if (unit.licenseType !== 'trial') return false;
  if (!unit.trialEndsAt) return true;
  const endsMs = new Date(unit.trialEndsAt).getTime();
  if (Number.isNaN(endsMs)) return true;
  return Date.now() > endsMs;
}

export function getTrialDaysRemaining(
  unit: Pick<PublicBarbershopUnit, 'licenseType' | 'trialEndsAt'>
): number {
  if (unit.licenseType !== 'trial' || !unit.trialEndsAt) return 0;
  const endsMs = new Date(unit.trialEndsAt).getTime();
  if (Number.isNaN(endsMs)) return 0;
  const diff = endsMs - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / 86_400_000);
}

export function isUnitOperational(
  unit: Pick<PublicBarbershopUnit, 'status' | 'licenseType' | 'trialEndsAt'>
): boolean {
  return unit.status === 'active' && !isUnitTrialExpired(unit);
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 15);
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function makeSlotId(date: string, barberId: string, time: string): string {
  return `${date}_${barberId}_${time.replace(':', '-')}`;
}

function randomId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

function isPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  return code === 'permission-denied' || msg.includes('Missing or insufficient permissions');
}

async function sha256Email(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

function mapUnitDoc(id: string, raw: Record<string, unknown>): AdminBarbershopUnit {
  const plan: SaaSPlan =
    raw.plan === 'Enterprise' || raw.plan === 'Pro' ? raw.plan : 'Starter';
  const status: UnitStatus = raw.status === 'suspended' ? 'suspended' : 'active';
  const licenseType: LicenseType =
    raw.licenseType === 'rental' || raw.licenseType === 'lifetime' || raw.licenseType === 'trial'
      ? raw.licenseType
      : 'trial';
  const createdAt = toIsoString(raw.createdAt);
  const trialEndsAt =
    licenseType === 'trial'
      ? raw.trialEndsAt instanceof Timestamp || typeof raw.trialEndsAt === 'string'
        ? toIsoString(raw.trialEndsAt)
        : new Date(new Date(createdAt).getTime() + TRIAL_DAYS * 86_400_000).toISOString()
      : null;
  const lifetimePaidAmount =
    typeof raw.lifetimePaidAmount === 'number'
      ? raw.lifetimePaidAmount
      : licenseType === 'lifetime'
        ? LIFETIME_PRICE_BRL
        : 0;
  const monthlyFee =
    licenseType === 'lifetime'
      ? 0
      : typeof raw.monthlyFee === 'number'
        ? raw.monthlyFee
        : planMonthlyFee(plan);
  const requestedLicenseType =
    raw.requestedLicenseType === 'rental' || raw.requestedLicenseType === 'lifetime'
      ? raw.requestedLicenseType
      : null;
  const requestedPlan: SaaSPlan | null =
    raw.requestedPlan === 'Starter' || raw.requestedPlan === 'Pro' || raw.requestedPlan === 'Enterprise'
      ? raw.requestedPlan
      : null;
  const requestedAt =
    raw.requestedAt instanceof Timestamp || typeof raw.requestedAt === 'string'
      ? toIsoString(raw.requestedAt)
      : null;

  return {
    id,
    name: String(raw.name ?? ''),
    city: String(raw.city ?? ''),
    address: String(raw.address ?? ''),
    phone: String(raw.phone ?? ''),
    plan,
    monthlyFee,
    status,
    loyaltyTarget: typeof raw.loyaltyTarget === 'number' ? raw.loyaltyTarget : 10,
    openHour: String(raw.openHour ?? '09:00'),
    closeHour: String(raw.closeHour ?? '20:00'),
    slotIntervalMinutes: typeof raw.slotIntervalMinutes === 'number' ? raw.slotIntervalMinutes : 30,
    heroImage: String(raw.heroImage ?? '/src/assets/images/barber_studio_hero_1795460941942.jpg'),
    ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : null,
    ownerEmail: typeof raw.ownerEmail === 'string' ? raw.ownerEmail : null,
    ownerAuthorized:
      typeof raw.ownerAuthorized === 'boolean'
        ? raw.ownerAuthorized
        : typeof raw.ownerUid === 'string' && raw.ownerUid.length > 0,
    licenseType,
    trialEndsAt,
    lifetimePaidAmount,
    requestedLicenseType,
    requestedPlan,
    requestedAt,
    hasPasscode: typeof raw.ownerUid === 'string' && raw.ownerUid.length > 0,
    appointmentsCount: 0,
    completedRevenue: 0,
    createdAt,
  };
}

function mapServiceDoc(id: string, raw: Record<string, unknown>): ServiceItem {
  const cat: ServiceCategory =
    raw.category === 'Barba' || raw.category === 'Combo' || raw.category === 'Tratamento'
      ? raw.category
      : 'Cabelo';
  return {
    id,
    unitId: String(raw.unitId ?? ''),
    unitOwnerUid: typeof raw.unitOwnerUid === 'string' ? raw.unitOwnerUid : null,
    name: String(raw.name ?? ''),
    category: cat,
    price: Number(raw.price ?? 0),
    durationMinutes: Number(raw.durationMinutes ?? 30),
    active: Boolean(raw.active),
  };
}

function mapBarberDoc(id: string, raw: Record<string, unknown>): BarberProfile {
  return {
    id,
    unitId: String(raw.unitId ?? ''),
    unitOwnerUid: typeof raw.unitOwnerUid === 'string' ? raw.unitOwnerUid : null,
    name: String(raw.name ?? ''),
    specialty: String(raw.specialty ?? ''),
    avatarUrl: String(raw.avatarUrl ?? '/src/assets/images/barber_avatar_lucas_1795460941192.jpg'),
    commissionRate: Number(raw.commissionRate ?? 50),
    active: Boolean(raw.active),
  };
}

function mapPromotionDoc(id: string, raw: Record<string, unknown>): UnitPromotion {
  return {
    id,
    unitId: String(raw.unitId ?? ''),
    unitOwnerUid: typeof raw.unitOwnerUid === 'string' ? raw.unitOwnerUid : null,
    title: String(raw.title ?? ''),
    message: String(raw.message ?? ''),
    highlight: String(raw.highlight ?? 'Promoção'),
    active: Boolean(raw.active),
    createdAt: toIsoString(raw.createdAt),
  };
}

function mapAppointmentDoc(id: string, raw: Record<string, unknown>): Appointment {
  const status: AppointmentStatus =
    raw.status === 'completed' || raw.status === 'cancelled' || raw.status === 'no_show'
      ? raw.status
      : 'confirmed';
  return {
    id,
    unitId: String(raw.unitId ?? ''),
    unitOwnerUid: typeof raw.unitOwnerUid === 'string' ? raw.unitOwnerUid : null,
    clientUid: typeof raw.clientUid === 'string' ? raw.clientUid : null,
    serviceId: String(raw.serviceId ?? ''),
    serviceName: String(raw.serviceName ?? ''),
    servicePrice: Number(raw.servicePrice ?? 0),
    durationMinutes: Number(raw.durationMinutes ?? 30),
    barberId: String(raw.barberId ?? ''),
    barberName: String(raw.barberName ?? ''),
    clientName: String(raw.clientName ?? ''),
    clientPhone: String(raw.clientPhone ?? ''),
    date: String(raw.date ?? ''),
    time: String(raw.time ?? ''),
    status,
    notes: String(raw.notes ?? ''),
    loyaltyAwarded: Boolean(raw.loyaltyAwarded),
    redeemedFreeCut: Boolean(raw.redeemedFreeCut),
    createdAt: toIsoString(raw.createdAt),
  };
}

function mapLoyaltyDoc(id: string, raw: Record<string, unknown>): LoyaltyRecord {
  return {
    key: id,
    unitId: String(raw.unitId ?? ''),
    unitOwnerUid: typeof raw.unitOwnerUid === 'string' ? raw.unitOwnerUid : null,
    clientUid: typeof raw.clientUid === 'string' ? raw.clientUid : null,
    clientPhone: String(raw.clientPhone ?? ''),
    clientName: String(raw.clientName ?? ''),
    clientEmail: typeof raw.clientEmail === 'string' && raw.clientEmail ? raw.clientEmail : undefined,
    clientBirthDate:
      typeof raw.clientBirthDate === 'string' && raw.clientBirthDate ? raw.clientBirthDate : undefined,
    clientInstagram:
      typeof raw.clientInstagram === 'string' && raw.clientInstagram ? raw.clientInstagram : undefined,
    clientPreferredStyle:
      typeof raw.clientPreferredStyle === 'string' && raw.clientPreferredStyle
        ? raw.clientPreferredStyle
        : undefined,
    points: Number(raw.points ?? 0),
    totalCompletedCuts: Number(raw.totalCompletedCuts ?? 0),
    freeCutsRedeemed: Number(raw.freeCutsRedeemed ?? 0),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

// ============================================================================
// PUBLIC CATALOG & AVAILABILITY
// ============================================================================
export async function listPublicUnits(): Promise<PublicBarbershopUnit[]> {
  const path = 'units';
  try {
    const q = query(collection(db, path), where('status', '==', 'active'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUnitDoc(d.id, d.data()));
  } catch (error) {
    if (isPermissionError(error)) handleFirestoreError(error, OperationType.LIST, path);
    throw error;
  }
}

export async function getUnitById(unitId: string): Promise<AdminBarbershopUnit | null> {
  const path = `units/${unitId}`;
  try {
    const snap = await getDoc(doc(db, 'units', unitId));
    if (!snap.exists()) return null;
    return mapUnitDoc(snap.id, snap.data());
  } catch (error) {
    if (isPermissionError(error)) handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function listActivePromotions(unitId: string): Promise<UnitPromotion[]> {
  const path = `units/${unitId}/promotions`;
  try {
    const q = query(collection(db, path), where('active', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapPromotionDoc(d.id, d.data()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    if (isPermissionError(error)) handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function listOccupiedSlots(unitId: string, date: string): Promise<OccupiedSlot[]> {
  const path = `units/${unitId}/occupiedSlots`;
  try {
    const q = query(
      collection(db, path),
      where('unitId', '==', unitId),
      where('date', '==', date),
      where('status', '==', 'confirmed')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        barberId: String(data.barberId ?? ''),
        time: String(data.time ?? ''),
      };
    });
  } catch (error) {
    if (isPermissionError(error)) handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

// ============================================================================
// INITIAL SEEDING (WHEN ADMIN CONNECTS TO EMPTY FIRESTORE)
// ============================================================================
export async function seedFirestoreIfEmpty(user: User): Promise<boolean> {
  if (!isAdminEmail(user.email)) return false;

  const unitsPath = 'units';
  const existing = await getDocs(collection(db, unitsPath));
  if (!existing.empty) return false;

  const batch = writeBatch(db);
  const seedUnits: Array<{
    id: string;
    name: string;
    city: string;
    address: string;
    phone: string;
    plan: SaaSPlan;
    loyaltyTarget: number;
    openHour: string;
    closeHour: string;
  }> = [
    {
      id: 'barbearia-vikings',
      name: 'Barbearia Vikings',
      city: 'Palmas, TO',
      address: 'Quadra 104 Sul, Av. LO-03, Sala 12',
      phone: '(63) 99214-8820',
      plan: 'Pro',
      loyaltyTarget: 10,
      openHour: '09:00',
      closeHour: '20:00',
    },
    {
      id: 'studio-navalha-club',
      name: 'Studio Navalha Club',
      city: 'São Paulo, SP',
      address: 'Rua Augusta, 1490 — Consolação',
      phone: '(11) 98421-3300',
      plan: 'Enterprise',
      loyaltyTarget: 8,
      openHour: '09:00',
      closeHour: '21:00',
    },
    {
      id: 'dom-rafael-barber',
      name: 'Dom Rafael Barber',
      city: 'Goiânia, GO',
      address: 'Av. T-10, 820 — Setor Bueno',
      phone: '(62) 99105-7744',
      plan: 'Starter',
      loyaltyTarget: 10,
      openHour: '08:30',
      closeHour: '19:30',
    },
  ];

  const trialEndsAt = Timestamp.fromMillis(Date.now() + TRIAL_DAYS * 86_400_000);
  for (const u of seedUnits) {
    batch.set(doc(db, 'units', u.id), {
      id: u.id,
      name: u.name,
      city: u.city,
      address: u.address,
      phone: u.phone,
      plan: u.plan,
      monthlyFee: planMonthlyFee(u.plan),
      status: 'active',
      loyaltyTarget: u.loyaltyTarget,
      openHour: u.openHour,
      closeHour: u.closeHour,
      slotIntervalMinutes: 30,
      heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
      ownerUid: null,
      ownerEmail: null,
      ownerAuthorized: false,
      licenseType: 'trial',
      trialEndsAt,
      lifetimePaidAmount: 0,
      requestedLicenseType: null,
      requestedPlan: null,
      requestedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const seedServices: Array<{
    id: string;
    unitId: string;
    name: string;
    category: ServiceCategory;
    price: number;
    durationMinutes: number;
  }> = [
    { id: 'srv-v-1', unitId: 'barbearia-vikings', name: 'Corte Degradê Navalhado', category: 'Cabelo', price: 55, durationMinutes: 45 },
    { id: 'srv-v-2', unitId: 'barbearia-vikings', name: 'Barba Terapia Toalha Quente', category: 'Barba', price: 45, durationMinutes: 30 },
    { id: 'srv-v-3', unitId: 'barbearia-vikings', name: 'Combo Vikings (Corte + Barba)', category: 'Combo', price: 90, durationMinutes: 60 },
    { id: 'srv-v-4', unitId: 'barbearia-vikings', name: 'Sobrancelha na Navalha', category: 'Tratamento', price: 20, durationMinutes: 15 },
    { id: 'srv-s-1', unitId: 'studio-navalha-club', name: 'Corte Executivo Tesoura', category: 'Cabelo', price: 75, durationMinutes: 45 },
    { id: 'srv-s-2', unitId: 'studio-navalha-club', name: 'Barba Premium & Óleo Essencial', category: 'Barba', price: 55, durationMinutes: 30 },
    { id: 'srv-d-1', unitId: 'dom-rafael-barber', name: 'Corte Social / Clássico', category: 'Cabelo', price: 45, durationMinutes: 30 },
    { id: 'srv-d-2', unitId: 'dom-rafael-barber', name: 'Combo Dom Rafael', category: 'Combo', price: 70, durationMinutes: 60 },
  ];

  for (const s of seedServices) {
    batch.set(doc(db, `units/${s.unitId}/services`, s.id), {
      ...s,
      unitOwnerUid: null,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const seedBarbers = [
    {
      id: 'brb-v-1',
      unitId: 'barbearia-vikings',
      name: 'Lucas Andrade',
      specialty: 'Degradê & Visagismo',
      avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
      commissionRate: 50,
    },
    {
      id: 'brb-v-2',
      unitId: 'barbearia-vikings',
      name: 'Rafael Costa',
      specialty: 'Fade Americano & Freestyle',
      avatarUrl: '/src/assets/images/barber_avatar_rafael_1795460942444.jpg',
      commissionRate: 50,
    },
    {
      id: 'brb-v-3',
      unitId: 'barbearia-vikings',
      name: 'Marcos Oliveira',
      specialty: 'Barba Terapia & Navalha',
      avatarUrl: '/src/assets/images/barber_avatar_marcos_1795460942827.jpg',
      commissionRate: 55,
    },
    {
      id: 'brb-s-1',
      unitId: 'studio-navalha-club',
      name: 'Henrique Moraes',
      specialty: 'Tesoura & Corte Clássico',
      avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
      commissionRate: 50,
    },
    {
      id: 'brb-d-1',
      unitId: 'dom-rafael-barber',
      name: 'Rafael Mendes',
      specialty: 'Corte & Barba Clássica',
      avatarUrl: '/src/assets/images/barber_avatar_rafael_1795460942444.jpg',
      commissionRate: 60,
    },
  ];

  for (const b of seedBarbers) {
    batch.set(doc(db, `units/${b.unitId}/barbers`, b.id), {
      ...b,
      unitOwnerUid: null,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const seedPromos = [
    {
      id: 'prm-v-1',
      unitId: 'barbearia-vikings',
      title: 'Terça & Quarta do Combo',
      message: 'Combo Vikings (Corte + Barba Terapia com toalha quente) por R$ 80,00 agendando até 16h.',
      highlight: 'Promoção',
    },
    {
      id: 'prm-v-2',
      unitId: 'barbearia-vikings',
      title: 'Horário Estendido às Sextas',
      message: 'Atendimento especial até as 20h com cortesia de café espresso e cerveja artesanal.',
      highlight: 'Aviso',
    },
    {
      id: 'prm-s-1',
      unitId: 'studio-navalha-club',
      title: 'Programa Fidelidade 8 Cortes',
      message: 'Ao completar 8 atendimentos concluídos, seu próximo corte executivo é por nossa conta.',
      highlight: 'Fidelidade',
    },
    {
      id: 'prm-d-1',
      unitId: 'dom-rafael-barber',
      title: 'Combo Clássico de Sábado',
      message: 'Corte Social + Barba Tradicional com agendamento antecipado garantido sem fila.',
      highlight: 'Destaque',
    },
  ];

  for (const p of seedPromos) {
    batch.set(doc(db, `units/${p.unitId}/promotions`, p.id), {
      ...p,
      unitOwnerUid: null,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'units');
  }
}

// ============================================================================
// CLIENT AUTHENTICATION & REGISTRATION VIA QR CODE
// ============================================================================
export async function registerClientViaQr(
  unitId: string,
  user: User,
  input: {
    name: string;
    phone: string;
    birthDate?: string;
    instagram?: string;
    preferredStyle?: string;
  }
): Promise<AuthSession> {
  const unit = await getUnitById(unitId);
  if (!unit || !isUnitOperational(unit)) {
    throw new Error(
      unit && isUnitTrialExpired(unit)
        ? 'O período de teste grátis de 20 dias desta barbearia foi encerrado. Aguarde a ativação da licença.'
        : 'Barbearia do QR Code não está ativa no momento.'
    );
  }

  const cleanName = input.name.trim().slice(0, 80);
  const cleanPhone = normalizePhone(input.phone);
  const cleanEmail = (user.email ?? '').trim().slice(0, 120);
  const cleanBirthDate = (input.birthDate ?? '').trim().slice(0, 10);
  const cleanInstagram = (input.instagram ?? '').trim().slice(0, 60);
  const cleanPreferredStyle = (input.preferredStyle ?? '').trim().slice(0, 60);

  if (cleanName.length < 2) throw new Error('Informe seu nome completo.');
  if (cleanPhone.length < 10) throw new Error('Informe um WhatsApp válido com DDD.');
  if (!cleanEmail) throw new Error('Conta Google sem e-mail válido.');

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const loyaltyPath = `units/${unit.id}/loyalty/${user.uid}`;
  const loyaltyRef = doc(db, `units/${unit.id}/loyalty`, user.uid);

  let existingUser: UserProfileDoc | null = null;
  try {
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      existingUser = userSnap.data() as UserProfileDoc;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const mergedUnits = Array.from(
    new Set([unit.id, ...(existingUser?.registeredUnitIds ?? [])])
  ).slice(0, 20);

  try {
    if (!existingUser) {
      await setDoc(userRef, {
        uid: user.uid,
        email: cleanEmail,
        name: cleanName,
        phone: cleanPhone,
        birthDate: cleanBirthDate,
        instagram: cleanInstagram,
        preferredStyle: cleanPreferredStyle,
        registeredUnitIds: mergedUnits,
        defaultUnitId: unit.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        name: cleanName,
        phone: cleanPhone,
        birthDate: cleanBirthDate,
        instagram: cleanInstagram,
        preferredStyle: cleanPreferredStyle,
        registeredUnitIds: mergedUnits,
        defaultUnitId: unit.id,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  try {
    const loyaltySnap = await getDoc(loyaltyRef);
    if (!loyaltySnap.exists()) {
      await setDoc(loyaltyRef, {
        key: user.uid,
        unitId: unit.id,
        unitOwnerUid: unit.ownerUid ?? null,
        clientUid: user.uid,
        clientPhone: cleanPhone,
        clientName: cleanName,
        clientEmail: cleanEmail,
        clientBirthDate: cleanBirthDate,
        clientInstagram: cleanInstagram,
        clientPreferredStyle: cleanPreferredStyle,
        points: 0,
        totalCompletedCuts: 0,
        freeCutsRedeemed: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(loyaltyRef, {
        clientName: cleanName,
        clientEmail: cleanEmail,
        clientBirthDate: cleanBirthDate,
        clientInstagram: cleanInstagram,
        clientPreferredStyle: cleanPreferredStyle,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, loyaltyPath);
  }

  return {
    token: await user.getIdToken(),
    uid: user.uid,
    email: cleanEmail,
    role: 'client',
    unitId: unit.id,
    unitName: unit.name,
    clientName: cleanName,
    clientPhone: cleanPhone,
    clientEmail: cleanEmail,
    clientBirthDate: cleanBirthDate || undefined,
    clientInstagram: cleanInstagram || undefined,
    clientPreferredStyle: cleanPreferredStyle || undefined,
  };
}

export async function loginExistingClient(
  user: User,
  preferredUnitId?: string
): Promise<
  | { session: AuthSession; requiresUnitSelection?: false }
  | { requiresUnitSelection: true; units: PublicBarbershopUnit[] }
> {
  const userPath = `users/${user.uid}`;
  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!profileSnap.exists()) {
    throw new Error(
      'Conta Google ainda não vinculada a uma barbearia. Leia o QR Code na recepção para fazer seu primeiro cadastro.'
    );
  }

  const profile = profileSnap.data() as UserProfileDoc;
  const activeUnits = (await listPublicUnits()).filter((u) => isUnitOperational(u));

  if (preferredUnitId) {
    const unit = activeUnits.find((u) => u.id === preferredUnitId);
    if (!unit) {
      throw new Error('Barbearia indisponível, suspensa ou com período de teste encerrado.');
    }

    const loyaltyRef = doc(db, `units/${unit.id}/loyalty`, user.uid);
    const loyaltyPath = `units/${unit.id}/loyalty/${user.uid}`;
    try {
      const loyaltySnap = await getDoc(loyaltyRef);
      if (!loyaltySnap.exists()) {
        await setDoc(loyaltyRef, {
          key: user.uid,
          unitId: unit.id,
          unitOwnerUid: unit.ownerUid ?? null,
          clientUid: user.uid,
          clientPhone: profile.phone,
          clientName: profile.name,
          clientEmail: profile.email,
          clientBirthDate: profile.birthDate ?? '',
          clientInstagram: profile.instagram ?? '',
          clientPreferredStyle: profile.preferredStyle ?? '',
          points: 0,
          totalCompletedCuts: 0,
          freeCutsRedeemed: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (!profile.registeredUnitIds.includes(unit.id)) {
        const nextList = Array.from(new Set([unit.id, ...profile.registeredUnitIds])).slice(0, 20);
        await updateDoc(doc(db, 'users', user.uid), {
          registeredUnitIds: nextList,
          defaultUnitId: unit.id,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, loyaltyPath);
    }

    return {
      session: {
        token: await user.getIdToken(),
        uid: user.uid,
        email: profile.email,
        role: 'client',
        unitId: unit.id,
        unitName: unit.name,
        clientName: profile.name,
        clientPhone: profile.phone,
        clientEmail: profile.email,
        clientBirthDate: profile.birthDate || undefined,
        clientInstagram: profile.instagram || undefined,
        clientPreferredStyle: profile.preferredStyle || undefined,
      },
    };
  }

  const registeredActive = activeUnits.filter((u) => profile.registeredUnitIds.includes(u.id));
  if (registeredActive.length === 0) {
    throw new Error(
      'Nenhuma barbearia ativa encontrada para este cadastro. Leia o QR Code da sua barbearia.'
    );
  }
  if (registeredActive.length > 1) {
    return {
      requiresUnitSelection: true,
      units: registeredActive,
    };
  }

  const target = registeredActive[0];
  return {
    session: {
      token: await user.getIdToken(),
      uid: user.uid,
      email: profile.email,
      role: 'client',
      unitId: target.id,
      unitName: target.name,
      clientName: profile.name,
      clientPhone: profile.phone,
      clientEmail: profile.email,
      clientBirthDate: profile.birthDate || undefined,
      clientInstagram: profile.instagram || undefined,
      clientPreferredStyle: profile.preferredStyle || undefined,
    },
  };
}

// ============================================================================
// CLIENT PORTAL QUERIES & MUTATIONS
// ============================================================================
export async function loadClientPortalData(unitId: string, uid: string) {
  const unit = await getUnitById(unitId);
  if (!unit || !isUnitOperational(unit)) {
    throw new Error(
      unit && isUnitTrialExpired(unit)
        ? 'O período de teste grátis de 20 dias desta barbearia expirou e o portal aguarda ativação do Aluguel ou Compra Vitalícia.'
        : 'Barbearia indisponível.'
    );
  }

  const [servicesSnap, barbersSnap, promosSnap, loyaltySnap, aptsSnap] = await Promise.all([
    getDocs(query(collection(db, `units/${unitId}/services`), where('active', '==', true))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, `units/${unitId}/services`)
    ),
    getDocs(query(collection(db, `units/${unitId}/barbers`), where('active', '==', true))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, `units/${unitId}/barbers`)
    ),
    getDocs(query(collection(db, `units/${unitId}/promotions`), where('active', '==', true))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, `units/${unitId}/promotions`)
    ),
    getDoc(doc(db, `units/${unitId}/loyalty`, uid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `units/${unitId}/loyalty/${uid}`)
    ),
    getDocs(query(collection(db, `units/${unitId}/appointments`), where('clientUid', '==', uid))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, `units/${unitId}/appointments`)
    ),
  ]);

  const services = servicesSnap.docs.map((d) => mapServiceDoc(d.id, d.data()));
  const barbers = barbersSnap.docs.map((d) => mapBarberDoc(d.id, d.data()));
  const promotions = promosSnap.docs
    .map((d) => mapPromotionDoc(d.id, d.data()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const loyalty: LoyaltyRecord = loyaltySnap.exists()
    ? mapLoyaltyDoc(loyaltySnap.id, loyaltySnap.data())
    : {
        key: uid,
        unitId,
        clientUid: uid,
        clientPhone: '',
        clientName: '',
        points: 0,
        totalCompletedCuts: 0,
        freeCutsRedeemed: 0,
        updatedAt: new Date().toISOString(),
      };

  const appointments = aptsSnap.docs
    .map((d) => mapAppointmentDoc(d.id, d.data()))
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  return { unit, services, barbers, promotions, loyalty, appointments };
}

export async function bookClientAppointment(params: {
  unitId: string;
  uid: string;
  clientName: string;
  clientPhone: string;
  serviceId: string;
  barberId: string;
  date: string;
  time: string;
  notes: string;
  redeemFreeCut: boolean;
}) {
  const unit = await getUnitById(params.unitId);
  if (!unit || !isUnitOperational(unit)) {
    throw new Error(
      unit && isUnitTrialExpired(unit)
        ? 'O período de teste de 20 dias desta barbearia expirou.'
        : 'Barbearia indisponível.'
    );
  }

  const srvSnap = await getDoc(doc(db, `units/${params.unitId}/services`, params.serviceId));
  if (!srvSnap.exists() || !srvSnap.data().active) throw new Error('Serviço não encontrado.');
  const service = mapServiceDoc(srvSnap.id, srvSnap.data());

  const brbSnap = await getDoc(doc(db, `units/${params.unitId}/barbers`, params.barberId));
  if (!brbSnap.exists() || !brbSnap.data().active) throw new Error('Profissional não encontrado.');
  const barber = mapBarberDoc(brbSnap.id, brbSnap.data());

  const slotId = makeSlotId(params.date, params.barberId, params.time);
  const slotRef = doc(db, `units/${params.unitId}/occupiedSlots`, slotId);
  const slotSnap = await getDoc(slotRef);
  if (slotSnap.exists() && slotSnap.data().status === 'confirmed') {
    throw new Error('Este horário já foi reservado. Escolha outro horário disponível.');
  }

  let appliedFreeCut = false;
  let currentLoyalty: LoyaltyRecord | null = null;
  const loyaltyRef = doc(db, `units/${params.unitId}/loyalty`, params.uid);

  if (params.redeemFreeCut) {
    const lSnap = await getDoc(loyaltyRef);
    if (!lSnap.exists()) throw new Error('Cartão fidelidade não encontrado.');
    currentLoyalty = mapLoyaltyDoc(lSnap.id, lSnap.data());
    if (currentLoyalty.points < unit.loyaltyTarget) {
      throw new Error('Saldo de fidelidade insuficiente para resgate.');
    }
    appliedFreeCut = true;
  }

  const aptId = randomId('apt');
  const aptRef = doc(db, `units/${params.unitId}/appointments`, aptId);
  const unitOwnerUid = unit.ownerUid ?? null;

  const batch = writeBatch(db);
  batch.set(aptRef, {
    id: aptId,
    unitId: params.unitId,
    unitOwnerUid,
    clientUid: params.uid,
    serviceId: service.id,
    serviceName: service.name,
    servicePrice: appliedFreeCut ? 0 : service.price,
    durationMinutes: service.durationMinutes,
    barberId: barber.id,
    barberName: barber.name,
    clientName: params.clientName.trim().slice(0, 80),
    clientPhone: normalizePhone(params.clientPhone),
    date: params.date,
    time: params.time,
    status: 'confirmed',
    notes: params.notes.trim().slice(0, 240),
    loyaltyAwarded: false,
    redeemedFreeCut: appliedFreeCut,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (!slotSnap.exists()) {
    batch.set(slotRef, {
      id: slotId,
      unitId: params.unitId,
      barberId: barber.id,
      date: params.date,
      time: params.time,
      status: 'confirmed',
      appointmentId: aptId,
      clientUid: params.uid,
      unitOwnerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(slotRef, {
      status: 'confirmed',
      appointmentId: aptId,
      clientUid: params.uid,
      unitOwnerUid,
      updatedAt: serverTimestamp(),
    });
  }

  if (appliedFreeCut && currentLoyalty) {
    batch.update(loyaltyRef, {
      points: currentLoyalty.points - unit.loyaltyTarget,
      freeCutsRedeemed: currentLoyalty.freeCutsRedeemed + 1,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${params.unitId}/appointments/${aptId}`);
  }
}

export async function cancelClientAppointment(unitId: string, appointmentId: string): Promise<void> {
  const aptRef = doc(db, `units/${unitId}/appointments`, appointmentId);
  const aptSnap = await getDoc(aptRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `units/${unitId}/appointments/${appointmentId}`)
  );
  if (!aptSnap.exists()) throw new Error('Agendamento não encontrado.');
  const apt = mapAppointmentDoc(aptSnap.id, aptSnap.data());
  if (apt.status !== 'confirmed') throw new Error('Apenas agendamentos confirmados podem ser cancelados.');

  const slotId = makeSlotId(apt.date, apt.barberId, apt.time);
  const slotRef = doc(db, `units/${unitId}/occupiedSlots`, slotId);
  const slotSnap = await getDoc(slotRef);

  const batch = writeBatch(db);
  batch.update(aptRef, {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
  if (slotSnap.exists() && slotSnap.data().appointmentId === appointmentId) {
    batch.update(slotRef, {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/appointments/${appointmentId}`);
  }
}

export async function findUnitsByOwnerEmail(rawEmail: string): Promise<PublicBarbershopUnit[]> {
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || !normalized.includes('@') || normalized.length < 5) {
    return [];
  }
  try {
    const hash = await sha256Email(normalized);
    const indexSnap = await getDoc(doc(db, 'unitEmailIndex', hash));
    if (!indexSnap.exists()) return [];
    const rawIds = indexSnap.data().unitIds;
    if (!Array.isArray(rawIds)) return [];
    const slugs = rawIds
      .filter((id): id is string => typeof id === 'string' && id.length >= 3)
      .slice(0, 20);
    const fetched = await Promise.all(slugs.map((id) => getUnitById(id).catch(() => null)));
    return fetched.filter((u): u is AdminBarbershopUnit => u !== null);
  } catch (error) {
    if (isPermissionError(error)) {
      handleFirestoreError(error, OperationType.GET, 'unitEmailIndex');
    }
    return [];
  }
}

// ============================================================================
// BARBER OWNER PANEL AUTH, QUERIES & MUTATIONS
// ============================================================================
export async function authenticateBarbershopOwner(
  unitId: string,
  user: User
): Promise<AuthSession> {
  const slug = unitId.trim().toLowerCase();
  const unit = await getUnitById(slug);
  if (!unit) throw new Error('Barbearia não encontrada. Verifique o ID (slug) informado.');

  const adminUser = isAdminEmail(user.email);
  if (unit.status === 'suspended' && !adminUser) {
    throw new Error('Esta unidade está suspensa pelo Super Admin.');
  }

  await user.reload().catch(() => undefined);
  const currentAuthUser = auth.currentUser;
  const userEmail = (user.email ?? '').trim().toLowerCase();
  const currentAuthEmail = (currentAuthUser?.email ?? '').trim().toLowerCase();

  if (
    !user.emailVerified ||
    !userEmail ||
    !currentAuthUser ||
    currentAuthUser.uid !== user.uid ||
    currentAuthEmail !== userEmail
  ) {
    throw new Error('Conta Google sem e-mail verificado salvo no Firebase Authentication.');
  }

  if (!adminUser) {
    if (!unit.ownerAuthorized) {
      throw new Error(
        `Acesso bloqueado: o Admin Geral ainda não cadastrou um e-mail autorizado para "${unit.name}".`
      );
    }

    let accessSnap;
    try {
      accessSnap = await getDoc(doc(db, 'unitAccess', unit.id));
    } catch (error) {
      if (isPermissionError(error)) {
        throw new Error(
          `Acesso bloqueado: o e-mail ${userEmail} não foi cadastrado pelo Admin Geral para gerenciar "${unit.name}".`
        );
      }
      throw error;
    }

    if (!accessSnap.exists()) {
      throw new Error(
        `Acesso bloqueado: o Admin Geral ainda não cadastrou um e-mail de proprietário para "${unit.name}".`
      );
    }

    const accessData = accessSnap.data();
    const authorizedEmail = String(accessData.ownerEmail ?? '').trim().toLowerCase();
    const accessOwnerUid = typeof accessData.ownerUid === 'string' ? accessData.ownerUid : null;

    if (!authorizedEmail || authorizedEmail !== userEmail) {
      throw new Error(
        `Acesso bloqueado: o e-mail ${userEmail} não está autorizado pelo Admin Geral para esta unidade.`
      );
    }

    if (unit.ownerUid && unit.ownerUid !== user.uid) {
      throw new Error(
        'Esta unidade possui outro vínculo ativo. Solicite ao Admin Geral a atualização do proprietário.'
      );
    }

    if (!unit.ownerUid || accessOwnerUid !== user.uid) {
      try {
        const claimBatch = writeBatch(db);
        claimBatch.update(doc(db, 'unitAccess', unit.id), {
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        });
        claimBatch.update(doc(db, 'units', unit.id), {
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        });
        await claimBatch.commit();

        // Sync active catalog items seeded before owner claim so toggling them keeps them visible
        if (isUnitOperational(unit)) {
          const [srvSnap, brbSnap, prmSnap] = await Promise.all([
            getDocs(query(collection(db, `units/${unit.id}/services`), where('active', '==', true))),
            getDocs(query(collection(db, `units/${unit.id}/barbers`), where('active', '==', true))),
            getDocs(query(collection(db, `units/${unit.id}/promotions`), where('active', '==', true))),
          ]);
          const syncBatch = writeBatch(db);
          let syncCount = 0;
          for (const snap of [srvSnap, brbSnap, prmSnap]) {
            for (const d of snap.docs) {
              if (d.data().unitOwnerUid !== user.uid) {
                syncBatch.update(d.ref, { unitOwnerUid: user.uid, updatedAt: serverTimestamp() });
                syncCount += 1;
              }
            }
          }
          if (syncCount > 0) {
            await syncBatch.commit();
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `units/${unit.id}`);
      }
    }
  }

  return {
    token: await user.getIdToken(),
    uid: user.uid,
    email: userEmail,
    role: 'barber',
    unitId: unit.id,
    unitName: unit.name,
  };
}

export async function loadBarberDashboardData(unitId: string, uid: string, userEmail: string) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const admin = isAdminEmail(userEmail);
  if (!admin) {
    const currentAuthUser = auth.currentUser;
    const normalizedEmail = userEmail.trim().toLowerCase();
    const currentAuthEmail = (currentAuthUser?.email ?? '').trim().toLowerCase();
    if (
      !currentAuthUser ||
      currentAuthUser.uid !== uid ||
      !currentAuthUser.emailVerified ||
      !normalizedEmail ||
      currentAuthEmail !== normalizedEmail
    ) {
      throw new Error('Acesso bloqueado: sessão inválida no Firebase Authentication.');
    }

    let accessSnap;
    try {
      accessSnap = await getDoc(doc(db, 'unitAccess', unitId));
    } catch (error) {
      if (isPermissionError(error)) {
        throw new Error(
          'Acesso bloqueado: autorização revogada ou e-mail não cadastrado pelo Admin Geral.'
        );
      }
      throw error;
    }

    if (!accessSnap.exists()) {
      throw new Error(
        'Acesso bloqueado: autorização revogada ou e-mail não cadastrado pelo Admin Geral.'
      );
    }

    const accessData = accessSnap.data();
    const authorizedEmail = String(accessData.ownerEmail ?? '').trim().toLowerCase();
    const accessOwnerUid = typeof accessData.ownerUid === 'string' ? accessData.ownerUid : null;
    if (
      !authorizedEmail ||
      authorizedEmail !== normalizedEmail ||
      unit.ownerUid !== uid ||
      accessOwnerUid !== uid
    ) {
      throw new Error(
        'Acesso bloqueado: seu e-mail não está mais autorizado pelo Admin Geral para esta unidade.'
      );
    }
  }

  if (isUnitTrialExpired(unit)) {
    return {
      unit,
      services: [],
      barbers: [],
      promotions: [],
      appointments: [],
      loyalty: [],
    };
  }

  // Sync any unclaimed subcollection items if owner just claimed or admin opens
  const servicesQ = admin
    ? collection(db, `units/${unitId}/services`)
    : query(collection(db, `units/${unitId}/services`), where('unitOwnerUid', '==', uid));
  const barbersQ = admin
    ? collection(db, `units/${unitId}/barbers`)
    : query(collection(db, `units/${unitId}/barbers`), where('unitOwnerUid', '==', uid));
  const promosQ = admin
    ? collection(db, `units/${unitId}/promotions`)
    : query(collection(db, `units/${unitId}/promotions`), where('unitOwnerUid', '==', uid));
  const aptsQ = admin
    ? collection(db, `units/${unitId}/appointments`)
    : query(collection(db, `units/${unitId}/appointments`), where('unitOwnerUid', '==', uid));
  const loyaltyQ = admin
    ? collection(db, `units/${unitId}/loyalty`)
    : query(collection(db, `units/${unitId}/loyalty`), where('unitOwnerUid', '==', uid));

  // If unit was seeded with unitOwnerUid: null and owner just claimed, also fetch active catalog items for display
  const [servicesSnap, activeServicesSnap, barbersSnap, activeBarbersSnap, promosSnap, activePromosSnap, aptsSnap, loyaltySnap] =
    await Promise.all([
      getDocs(servicesQ).catch((e) => handleFirestoreError(e, OperationType.LIST, `units/${unitId}/services`)),
      admin
        ? Promise.resolve(null)
        : getDocs(query(collection(db, `units/${unitId}/services`), where('active', '==', true))).catch(() => null),
      getDocs(barbersQ).catch((e) => handleFirestoreError(e, OperationType.LIST, `units/${unitId}/barbers`)),
      admin
        ? Promise.resolve(null)
        : getDocs(query(collection(db, `units/${unitId}/barbers`), where('active', '==', true))).catch(() => null),
      getDocs(promosQ).catch((e) => handleFirestoreError(e, OperationType.LIST, `units/${unitId}/promotions`)),
      admin
        ? Promise.resolve(null)
        : getDocs(query(collection(db, `units/${unitId}/promotions`), where('active', '==', true))).catch(() => null),
      getDocs(aptsQ).catch((e) => handleFirestoreError(e, OperationType.LIST, `units/${unitId}/appointments`)),
      getDocs(loyaltyQ).catch((e) => handleFirestoreError(e, OperationType.LIST, `units/${unitId}/loyalty`)),
    ]);

  const mergeById = <T extends { id: string }>(
    primary: T[],
    extra: T[]
  ): T[] => {
    const map = new Map<string, T>();
    for (const item of extra) map.set(item.id, item);
    for (const item of primary) map.set(item.id, item);
    return Array.from(map.values());
  };

  const services = mergeById(
    servicesSnap.docs.map((d) => mapServiceDoc(d.id, d.data())),
    activeServicesSnap ? activeServicesSnap.docs.map((d) => mapServiceDoc(d.id, d.data())) : []
  );

  const barbers = mergeById(
    barbersSnap.docs.map((d) => mapBarberDoc(d.id, d.data())),
    activeBarbersSnap ? activeBarbersSnap.docs.map((d) => mapBarberDoc(d.id, d.data())) : []
  );

  const promotions = mergeById(
    promosSnap.docs.map((d) => mapPromotionDoc(d.id, d.data())),
    activePromosSnap ? activePromosSnap.docs.map((d) => mapPromotionDoc(d.id, d.data())) : []
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const appointments = aptsSnap.docs
    .map((d) => mapAppointmentDoc(d.id, d.data()))
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  const loyalty = loyaltySnap.docs
    .map((d) => mapLoyaltyDoc(d.id, d.data()))
    .sort((a, b) => b.points - a.points);

  return { unit, services, barbers, promotions, appointments, loyalty };
}

export async function updateAppointmentStatusAsBarber(
  unitId: string,
  appointmentId: string,
  status: AppointmentStatus
): Promise<void> {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const aptRef = doc(db, `units/${unitId}/appointments`, appointmentId);
  const aptSnap = await getDoc(aptRef).catch((e) =>
    handleFirestoreError(e, OperationType.GET, `units/${unitId}/appointments/${appointmentId}`)
  );
  if (!aptSnap.exists()) throw new Error('Agendamento não encontrado.');
  const apt = mapAppointmentDoc(aptSnap.id, aptSnap.data());

  if (apt.status !== 'confirmed') {
    throw new Error('Somente agendamentos confirmados podem ser alterados.');
  }

  const batch = writeBatch(db);
  const shouldAwardPoint = status === 'completed' && !apt.loyaltyAwarded && !apt.redeemedFreeCut;

  batch.update(aptRef, {
    status,
    loyaltyAwarded: shouldAwardPoint ? true : apt.loyaltyAwarded,
    unitOwnerUid: unit.ownerUid ?? null,
    updatedAt: serverTimestamp(),
  });

  if (status === 'cancelled' || status === 'no_show') {
    const slotId = makeSlotId(apt.date, apt.barberId, apt.time);
    const slotRef = doc(db, `units/${unitId}/occupiedSlots`, slotId);
    const slotSnap = await getDoc(slotRef);
    if (slotSnap.exists() && slotSnap.data().appointmentId === appointmentId) {
      batch.update(slotRef, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (shouldAwardPoint) {
    const loyaltyKey = apt.clientUid || `walkin_${normalizePhone(apt.clientPhone)}`;
    const loyaltyRef = doc(db, `units/${unitId}/loyalty`, loyaltyKey);
    const lSnap = await getDoc(loyaltyRef);
    if (lSnap.exists()) {
      const existing = mapLoyaltyDoc(lSnap.id, lSnap.data());
      batch.update(loyaltyRef, {
        points: existing.points + 1,
        totalCompletedCuts: existing.totalCompletedCuts + 1,
        unitOwnerUid: unit.ownerUid ?? null,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(loyaltyRef, {
        key: loyaltyKey,
        unitId,
        unitOwnerUid: unit.ownerUid ?? null,
        clientUid: apt.clientUid ?? null,
        clientPhone: normalizePhone(apt.clientPhone),
        clientName: apt.clientName,
        points: 1,
        totalCompletedCuts: 1,
        freeCutsRedeemed: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/appointments/${appointmentId}`);
  }
}

export async function createWalkInAppointmentAsBarber(params: {
  unitId: string;
  serviceId: string;
  barberId: string;
  clientName: string;
  clientPhone: string;
  date: string;
  time: string;
  notes?: string;
}) {
  const unit = await getUnitById(params.unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const srvSnap = await getDoc(doc(db, `units/${params.unitId}/services`, params.serviceId));
  if (!srvSnap.exists()) throw new Error('Serviço não encontrado.');
  const service = mapServiceDoc(srvSnap.id, srvSnap.data());

  const brbSnap = await getDoc(doc(db, `units/${params.unitId}/barbers`, params.barberId));
  if (!brbSnap.exists()) throw new Error('Barbeiro não encontrado.');
  const barber = mapBarberDoc(brbSnap.id, brbSnap.data());

  const slotId = makeSlotId(params.date, params.barberId, params.time);
  const slotRef = doc(db, `units/${params.unitId}/occupiedSlots`, slotId);
  const slotSnap = await getDoc(slotRef);
  if (slotSnap.exists() && slotSnap.data().status === 'confirmed') {
    throw new Error('Horário já ocupado para este profissional.');
  }

  const cleanName = params.clientName.trim().slice(0, 80);
  const cleanPhone = normalizePhone(params.clientPhone);
  if (cleanName.length < 2) throw new Error('Informe o nome do cliente.');
  if (cleanPhone.length < 10) throw new Error('Informe um WhatsApp válido com DDD.');

  const aptId = randomId('apt');
  const unitOwnerUid = unit.ownerUid ?? null;
  const batch = writeBatch(db);

  batch.set(doc(db, `units/${params.unitId}/appointments`, aptId), {
    id: aptId,
    unitId: params.unitId,
    unitOwnerUid,
    clientUid: null,
    serviceId: service.id,
    serviceName: service.name,
    servicePrice: service.price,
    durationMinutes: service.durationMinutes,
    barberId: barber.id,
    barberName: barber.name,
    clientName: cleanName,
    clientPhone: cleanPhone,
    date: params.date,
    time: params.time,
    status: 'confirmed',
    notes: (params.notes ?? 'Encaixe registrado no balcão').slice(0, 240),
    loyaltyAwarded: false,
    redeemedFreeCut: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (!slotSnap.exists()) {
    batch.set(slotRef, {
      id: slotId,
      unitId: params.unitId,
      barberId: barber.id,
      date: params.date,
      time: params.time,
      status: 'confirmed',
      appointmentId: aptId,
      clientUid: null,
      unitOwnerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(slotRef, {
      status: 'confirmed',
      appointmentId: aptId,
      clientUid: null,
      unitOwnerUid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${params.unitId}/appointments/${aptId}`);
  }
}

export async function createServiceAsBarber(
  unitId: string,
  input: { name: string; category: ServiceCategory; price: number; durationMinutes: number }
) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const id = randomId('srv');
  try {
    await setDoc(doc(db, `units/${unitId}/services`, id), {
      id,
      unitId,
      unitOwnerUid: unit.ownerUid ?? null,
      name: input.name.trim().slice(0, 80),
      category: input.category,
      price: Math.max(0, Math.min(10000, Number(input.price))),
      durationMinutes: Math.max(5, Math.min(360, Math.round(Number(input.durationMinutes)))),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `units/${unitId}/services/${id}`);
  }
}

export async function toggleServiceActiveAsBarber(unitId: string, srv: ServiceItem) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');
  try {
    await updateDoc(doc(db, `units/${unitId}/services`, srv.id), {
      active: !srv.active,
      unitOwnerUid: unit.ownerUid ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/services/${srv.id}`);
  }
}

export async function deleteServiceAsBarber(unitId: string, serviceId: string) {
  try {
    await deleteDoc(doc(db, `units/${unitId}/services`, serviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `units/${unitId}/services/${serviceId}`);
  }
}

export async function createBarberAsOwner(
  unitId: string,
  input: { name: string; specialty: string; commissionRate: number }
) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const id = randomId('brb');
  try {
    await setDoc(doc(db, `units/${unitId}/barbers`, id), {
      id,
      unitId,
      unitOwnerUid: unit.ownerUid ?? null,
      name: input.name.trim().slice(0, 80),
      specialty: input.specialty.trim().slice(0, 100),
      avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
      commissionRate: Math.max(0, Math.min(100, Number(input.commissionRate))),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `units/${unitId}/barbers/${id}`);
  }
}

export async function toggleBarberActiveAsOwner(unitId: string, barber: BarberProfile) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');
  try {
    await updateDoc(doc(db, `units/${unitId}/barbers`, barber.id), {
      active: !barber.active,
      unitOwnerUid: unit.ownerUid ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/barbers/${barber.id}`);
  }
}

export async function deleteBarberAsOwner(unitId: string, barberId: string) {
  try {
    await deleteDoc(doc(db, `units/${unitId}/barbers`, barberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `units/${unitId}/barbers/${barberId}`);
  }
}

export async function adjustLoyaltyAsOwner(
  unitId: string,
  loyaltyKey: string,
  action: 'add' | 'redeem',
  loyaltyTarget: number
) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const ref = doc(db, `units/${unitId}/loyalty`, loyaltyKey);
  const snap = await getDoc(ref).catch((e) =>
    handleFirestoreError(e, OperationType.GET, `units/${unitId}/loyalty/${loyaltyKey}`)
  );
  if (!snap.exists()) throw new Error('Registro de fidelidade não encontrado.');
  const rec = mapLoyaltyDoc(snap.id, snap.data());

  if (action === 'redeem' && rec.points < loyaltyTarget) {
    throw new Error('Saldo insuficiente para resgate.');
  }

  try {
    await updateDoc(ref, {
      points: action === 'add' ? rec.points + 1 : rec.points - loyaltyTarget,
      totalCompletedCuts: action === 'add' ? rec.totalCompletedCuts + 1 : rec.totalCompletedCuts,
      freeCutsRedeemed: action === 'redeem' ? rec.freeCutsRedeemed + 1 : rec.freeCutsRedeemed,
      unitOwnerUid: unit.ownerUid ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/loyalty/${loyaltyKey}`);
  }
}

export async function createPromotionAsOwner(
  unitId: string,
  input: { title: string; highlight: string; message: string }
) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');
  const validHighlight = ['Promoção', 'Aviso', 'Fidelidade', 'Destaque'].includes(input.highlight)
    ? input.highlight
    : 'Promoção';

  const id = randomId('prm');
  try {
    await setDoc(doc(db, `units/${unitId}/promotions`, id), {
      id,
      unitId,
      unitOwnerUid: unit.ownerUid ?? null,
      title: input.title.trim().slice(0, 80),
      highlight: validHighlight,
      message: input.message.trim().slice(0, 240),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `units/${unitId}/promotions/${id}`);
  }
}

export async function togglePromotionActiveAsOwner(unitId: string, promo: UnitPromotion) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');
  try {
    await updateDoc(doc(db, `units/${unitId}/promotions`, promo.id), {
      active: !promo.active,
      unitOwnerUid: unit.ownerUid ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}/promotions/${promo.id}`);
  }
}

export async function deletePromotionAsOwner(unitId: string, promoId: string) {
  try {
    await deleteDoc(doc(db, `units/${unitId}/promotions`, promoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `units/${unitId}/promotions/${promoId}`);
  }
}

export async function updateUnitConfigAsOwner(
  unitId: string,
  input: {
    name: string;
    city: string;
    address: string;
    phone: string;
    openHour: string;
    closeHour: string;
    loyaltyTarget: number;
  }
) {
  try {
    await updateDoc(doc(db, 'units', unitId), {
      name: input.name.trim().slice(0, 80),
      city: input.city.trim().slice(0, 80),
      address: input.address.trim().slice(0, 140),
      phone: input.phone.trim().slice(0, 24),
      openHour: input.openHour,
      closeHour: input.closeHour,
      loyaltyTarget: Math.max(3, Math.min(30, Math.round(Number(input.loyaltyTarget)))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}`);
  }
}

export async function requestUnitLicenseAsOwner(
  unitId: string,
  licenseType: 'rental' | 'lifetime',
  plan?: SaaSPlan
) {
  try {
    await updateDoc(doc(db, 'units', unitId), {
      requestedLicenseType: licenseType,
      requestedPlan: licenseType === 'rental' ? plan ?? 'Pro' : null,
      requestedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}`);
  }
}

// ============================================================================
// SUPER ADMIN SAAS CONSOLE
// ============================================================================
export async function loadAdminOverviewData(user: User) {
  if (!isAdminEmail(user.email)) {
    throw new Error('Acesso restrito exclusivamente ao administrador geral.');
  }

  await seedFirestoreIfEmpty(user);

  const [unitsSnap, accessSnap, emailIndexSnap] = await Promise.all([
    getDocs(collection(db, 'units')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, 'units')
    ),
    getDocs(collection(db, 'unitAccess')).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, 'unitAccess')
    ),
    getDocs(collection(db, 'unitEmailIndex')).catch(() => null),
  ]);

  const accessByUnit = new Map<string, { ownerEmail: string | null; ownerUid: string | null }>();
  for (const d of accessSnap.docs) {
    const raw = d.data();
    accessByUnit.set(d.id, {
      ownerEmail: typeof raw.ownerEmail === 'string' ? raw.ownerEmail : null,
      ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : null,
    });
  }

  const syncBatch = writeBatch(db);
  let syncUpdates = 0;
  const unitsList = unitsSnap.docs.map((d) => {
    const raw = d.data();
    const mapped = mapUnitDoc(d.id, raw);
    const access = accessByUnit.get(d.id);
    const authorized = Boolean(access?.ownerEmail);
    if (raw.ownerAuthorized !== authorized) {
      syncBatch.update(d.ref, {
        ownerAuthorized: authorized,
        updatedAt: serverTimestamp(),
      });
      syncUpdates += 1;
    }
    return {
      ...mapped,
      ownerEmail: access?.ownerEmail ?? mapped.ownerEmail ?? null,
      ownerAuthorized: authorized,
    };
  });

  if (emailIndexSnap) {
    const expectedByHash = new Map<string, string[]>();
    for (const [uId, access] of accessByUnit.entries()) {
      const cleanEmail = (access.ownerEmail ?? '').trim().toLowerCase();
      if (!cleanEmail) continue;
      const hash = await sha256Email(cleanEmail);
      const list = expectedByHash.get(hash) ?? [];
      if (!list.includes(uId) && list.length < 20) {
        list.push(uId);
        expectedByHash.set(hash, list);
      }
    }

    const existingByHash = new Map<string, string[]>();
    for (const d of emailIndexSnap.docs) {
      const rawIds = d.data().unitIds;
      const cleanIds = Array.isArray(rawIds)
        ? rawIds.filter((id): id is string => typeof id === 'string')
        : [];
      if (!expectedByHash.has(d.id)) {
        syncBatch.delete(d.ref);
        syncUpdates += 1;
      } else {
        existingByHash.set(d.id, cleanIds);
      }
    }

    for (const [hash, expectedIds] of expectedByHash.entries()) {
      const sortedExpected = [...expectedIds].sort();
      const existingIds = existingByHash.get(hash);
      if (!existingIds) {
        syncBatch.set(doc(db, 'unitEmailIndex', hash), {
          emailHash: hash,
          unitIds: sortedExpected,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncUpdates += 1;
      } else {
        const sortedExisting = [...existingIds].sort();
        const same =
          sortedExpected.length === sortedExisting.length &&
          sortedExpected.every((val, idx) => val === sortedExisting[idx]);
        if (!same) {
          syncBatch.update(doc(db, 'unitEmailIndex', hash), {
            unitIds: sortedExpected,
            updatedAt: serverTimestamp(),
          });
          syncUpdates += 1;
        }
      }
    }
  }

  if (syncUpdates > 0) {
    await syncBatch.commit().catch(() => undefined);
  }

  const enriched = await Promise.all(
    unitsList.map(async (u) => {
      const aptsSnap = await getDocs(collection(db, `units/${u.id}/appointments`)).catch(() => null);
      const apts = aptsSnap ? aptsSnap.docs.map((d) => mapAppointmentDoc(d.id, d.data())) : [];
      const completedRevenue = apts
        .filter((a) => a.status === 'completed')
        .reduce((sum, a) => sum + a.servicePrice, 0);
      return {
        ...u,
        appointmentsCount: apts.length,
        completedRevenue,
      };
    })
  );

  const activeUnits = enriched.filter((u) => isUnitOperational(u));
  const expiredTrialUnits = enriched.filter((u) => u.status === 'active' && isUnitTrialExpired(u)).length;
  const mrr = activeUnits
    .filter((u) => u.licenseType === 'rental')
    .reduce((sum, u) => sum + u.monthlyFee, 0);
  const lifetimeRevenue = enriched.reduce((sum, u) => sum + (u.lifetimePaidAmount ?? 0), 0);
  const totalAppointments = enriched.reduce((sum, u) => sum + u.appointmentsCount, 0);
  const platformGmv = enriched.reduce((sum, u) => sum + u.completedRevenue, 0);

  return {
    units: enriched,
    metrics: {
      totalUnits: enriched.length,
      activeUnits: activeUnits.length,
      expiredTrialUnits,
      mrr,
      lifetimeRevenue,
      totalAppointments,
      platformGmv,
    },
  };
}

export async function createUnitAsAdmin(input: {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  plan: SaaSPlan;
  licenseType?: LicenseType;
  ownerEmail?: string;
}) {
  const slug = input.id.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)) {
    throw new Error('Slug inválido. Use letras minúsculas, números e hífens (ex: minha-barbearia).');
  }

  const cleanOwnerEmail = (input.ownerEmail ?? '').trim().toLowerCase().slice(0, 120);
  if (cleanOwnerEmail && (!cleanOwnerEmail.includes('@') || cleanOwnerEmail.length < 5)) {
    throw new Error('Informe um e-mail Google válido para o proprietário.');
  }

  const existing = await getDoc(doc(db, 'units', slug));
  if (existing.exists()) throw new Error('Já existe uma barbearia com este ID.');

  const plan: SaaSPlan =
    input.plan === 'Enterprise' || input.plan === 'Pro' ? input.plan : 'Starter';
  const licenseType: LicenseType =
    input.licenseType === 'rental' || input.licenseType === 'lifetime' ? input.licenseType : 'trial';

  const batch = writeBatch(db);
  batch.set(doc(db, 'units', slug), {
    id: slug,
    name: input.name.trim().slice(0, 80),
    city: input.city.trim().slice(0, 80),
    address: (input.address.trim() || 'Endereço a configurar').slice(0, 140),
    phone: (input.phone.trim() || '(00) 00000-0000').slice(0, 24),
    plan,
    monthlyFee: licenseType === 'lifetime' ? 0 : planMonthlyFee(plan),
    status: 'active',
    loyaltyTarget: 10,
    openHour: '09:00',
    closeHour: '20:00',
    slotIntervalMinutes: 30,
    heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
    ownerUid: null,
    ownerEmail: null,
    ownerAuthorized: Boolean(cleanOwnerEmail),
    licenseType,
    trialEndsAt:
      licenseType === 'trial' ? Timestamp.fromMillis(Date.now() + TRIAL_DAYS * 86_400_000) : null,
    lifetimePaidAmount: licenseType === 'lifetime' ? LIFETIME_PRICE_BRL : 0,
    requestedLicenseType: null,
    requestedPlan: null,
    requestedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (cleanOwnerEmail) {
    batch.set(doc(db, 'unitAccess', slug), {
      unitId: slug,
      ownerEmail: cleanOwnerEmail,
      ownerUid: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const emailHash = await sha256Email(cleanOwnerEmail);
    const indexRef = doc(db, 'unitEmailIndex', emailHash);
    const indexSnap = await getDoc(indexRef);
    if (indexSnap.exists()) {
      const rawUnitIds: unknown[] = Array.isArray(indexSnap.data().unitIds)
        ? (indexSnap.data().unitIds as unknown[])
        : [];
      const currentIds = rawUnitIds.filter((id: unknown): id is string => typeof id === 'string');
      const nextIds = Array.from(new Set([...currentIds, slug])).slice(0, 20);
      batch.update(indexRef, {
        unitIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(indexRef, {
        emailHash,
        unitIds: [slug],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const srvId = randomId('srv');
  batch.set(doc(db, `units/${slug}/services`, srvId), {
    id: srvId,
    unitId: slug,
    unitOwnerUid: null,
    name: 'Corte Clássico / Degradê',
    category: 'Cabelo',
    price: 50,
    durationMinutes: 45,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const brbId = randomId('brb');
  batch.set(doc(db, `units/${slug}/barbers`, brbId), {
    id: brbId,
    unitId: slug,
    unitOwnerUid: null,
    name: 'Barbeiro Titular',
    specialty: 'Corte & Barba',
    avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
    commissionRate: 50,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${slug}`);
  }
}

export async function setUnitOwnerEmailAsAdmin(unitId: string, rawEmail: string | null) {
  const cleanEmail = (rawEmail ?? '').trim().toLowerCase().slice(0, 120);
  if (cleanEmail && (!cleanEmail.includes('@') || cleanEmail.length < 5)) {
    throw new Error('Informe um e-mail Google válido.');
  }

  const unitRef = doc(db, 'units', unitId);
  const accessRef = doc(db, 'unitAccess', unitId);

  try {
    const accessSnap = await getDoc(accessRef);
    const oldEmail = accessSnap.exists()
      ? String(accessSnap.data().ownerEmail ?? '').trim().toLowerCase()
      : '';
    const batch = writeBatch(db);

    batch.update(unitRef, {
      ownerUid: null,
      ownerEmail: null,
      ownerAuthorized: Boolean(cleanEmail),
      updatedAt: serverTimestamp(),
    });

    if (oldEmail && oldEmail !== cleanEmail) {
      const oldHash = await sha256Email(oldEmail);
      const oldIndexRef = doc(db, 'unitEmailIndex', oldHash);
      const oldIndexSnap = await getDoc(oldIndexRef);
      if (oldIndexSnap.exists()) {
        const rawOldIds: unknown[] = Array.isArray(oldIndexSnap.data().unitIds)
          ? (oldIndexSnap.data().unitIds as unknown[])
          : [];
        const currentIds = rawOldIds.filter((id: unknown): id is string => typeof id === 'string');
        const remainingIds = currentIds.filter((id: string) => id !== unitId);
        if (remainingIds.length === 0) {
          batch.delete(oldIndexRef);
        } else {
          batch.update(oldIndexRef, {
            unitIds: remainingIds,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    if (cleanEmail) {
      if (accessSnap.exists()) {
        batch.update(accessRef, {
          ownerEmail: cleanEmail,
          ownerUid: null,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(accessRef, {
          unitId,
          ownerEmail: cleanEmail,
          ownerUid: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const newHash = await sha256Email(cleanEmail);
      const newIndexRef = doc(db, 'unitEmailIndex', newHash);
      const newIndexSnap = await getDoc(newIndexRef);
      if (newIndexSnap.exists()) {
        const rawNewIds: unknown[] = Array.isArray(newIndexSnap.data().unitIds)
          ? (newIndexSnap.data().unitIds as unknown[])
          : [];
        const currentIds = rawNewIds.filter((id: unknown): id is string => typeof id === 'string');
        const nextIds = Array.from(new Set([...currentIds, unitId])).slice(0, 20);
        batch.update(newIndexRef, {
          unitIds: nextIds,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(newIndexRef, {
          emailHash: newHash,
          unitIds: [unitId],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else if (accessSnap.exists()) {
      batch.delete(accessRef);
    }

    await batch.commit();

    // Clear unitOwnerUid on all subcollections so any previous owner immediately loses list access
    const subcols = ['services', 'barbers', 'promotions', 'appointments', 'loyalty', 'occupiedSlots'];
    const subSnaps = await Promise.all(
      subcols.map((sub) => getDocs(collection(db, `units/${unitId}/${sub}`)))
    );
    const refsToClear: Array<ReturnType<typeof doc>> = [];
    for (const snap of subSnaps) {
      for (const d of snap.docs) {
        if (d.data().unitOwnerUid != null) {
          refsToClear.push(d.ref);
        }
      }
    }

    for (let i = 0; i < refsToClear.length; i += 450) {
      const chunkBatch = writeBatch(db);
      for (const ref of refsToClear.slice(i, i + 450)) {
        chunkBatch.update(ref, {
          unitOwnerUid: null,
          updatedAt: serverTimestamp(),
        });
      }
      await chunkBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `unitAccess/${unitId}`);
  }
}

export async function updateUnitAsAdmin(
  unitId: string,
  patch: {
    status?: UnitStatus;
    plan?: SaaSPlan;
    licenseAction?: 'activate_rental' | 'activate_lifetime' | 'start_trial' | 'expire_trial_now';
  }
) {
  const unit = await getUnitById(unitId);
  if (!unit) throw new Error('Barbearia não encontrada.');

  const effectivePlan =
    patch.plan === 'Starter' || patch.plan === 'Pro' || patch.plan === 'Enterprise'
      ? patch.plan
      : unit.plan;

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.status === 'active' || patch.status === 'suspended') {
    payload.status = patch.status;
  }
  if (patch.plan === 'Starter' || patch.plan === 'Pro' || patch.plan === 'Enterprise') {
    payload.plan = patch.plan;
    if (patch.licenseAction !== 'activate_lifetime' && unit.licenseType !== 'lifetime') {
      payload.monthlyFee = planMonthlyFee(patch.plan);
    }
  }

  if (patch.licenseAction === 'activate_rental') {
    payload.licenseType = 'rental';
    payload.trialEndsAt = null;
    payload.monthlyFee = planMonthlyFee(effectivePlan);
    payload.status = 'active';
    payload.requestedLicenseType = null;
    payload.requestedPlan = null;
    payload.requestedAt = null;
  } else if (patch.licenseAction === 'activate_lifetime') {
    payload.licenseType = 'lifetime';
    payload.trialEndsAt = null;
    payload.monthlyFee = 0;
    payload.lifetimePaidAmount = LIFETIME_PRICE_BRL;
    payload.status = 'active';
    payload.requestedLicenseType = null;
    payload.requestedPlan = null;
    payload.requestedAt = null;
  } else if (patch.licenseAction === 'start_trial') {
    payload.licenseType = 'trial';
    payload.trialEndsAt = Timestamp.fromMillis(Date.now() + TRIAL_DAYS * 86_400_000);
    payload.monthlyFee = planMonthlyFee(effectivePlan);
    payload.status = 'active';
    payload.requestedLicenseType = null;
    payload.requestedPlan = null;
    payload.requestedAt = null;
  } else if (patch.licenseAction === 'expire_trial_now') {
    payload.licenseType = 'trial';
    payload.trialEndsAt = Timestamp.fromMillis(Date.now() - 60_000);
    payload.monthlyFee = planMonthlyFee(effectivePlan);
  }

  try {
    await updateDoc(doc(db, 'units', unitId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}`);
  }
}

export async function deleteUnitAsAdmin(unitId: string) {
  const subcols = ['services', 'barbers', 'promotions', 'occupiedSlots', 'appointments', 'loyalty'];
  try {
    for (const sub of subcols) {
      const snap = await getDocs(collection(db, `units/${unitId}/${sub}`));
      for (const d of snap.docs) {
        await deleteDoc(d.ref);
      }
    }
    const accessSnap = await getDoc(doc(db, 'unitAccess', unitId));
    if (accessSnap.exists()) {
      const oldEmail = String(accessSnap.data().ownerEmail ?? '').trim().toLowerCase();
      if (oldEmail) {
        const oldHash = await sha256Email(oldEmail);
        const oldIndexRef = doc(db, 'unitEmailIndex', oldHash);
        const oldIndexSnap = await getDoc(oldIndexRef);
        if (oldIndexSnap.exists()) {
          const rawOldIds: unknown[] = Array.isArray(oldIndexSnap.data().unitIds)
            ? (oldIndexSnap.data().unitIds as unknown[])
            : [];
          const currentIds = rawOldIds.filter((id: unknown): id is string => typeof id === 'string');
          const remainingIds = currentIds.filter((id: string) => id !== unitId);
          if (remainingIds.length === 0) {
            await deleteDoc(oldIndexRef);
          } else {
            await updateDoc(oldIndexRef, {
              unitIds: remainingIds,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      await deleteDoc(accessSnap.ref);
    }
    await deleteDoc(doc(db, 'units', unitId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `units/${unitId}`);
  }
}
