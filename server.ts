import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  AdminBarbershopUnit,
  Appointment,
  AppointmentStatus,
  BarberProfile,
  LoyaltyRecord,
  PublicBarbershopUnit,
  SaaSPlan,
  ServiceCategory,
  ServiceItem,
  UnitPromotion,
  UnitStatus,
  UserRole,
} from './src/types/hubbarber.ts';

interface InternalBarbershopUnit extends PublicBarbershopUnit {
  monthlyFee: number;
  passcodeHash: string | null;
  createdAt: string;
}

interface SessionRecord {
  token: string;
  role: UserRole;
  unitId?: string;
  clientName?: string;
  clientPhone?: string;
  expiresAt: number;
}

interface AuthedRequest extends Request {
  session?: SessionRecord;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// ============================================================================
// CRYPTO & PASSWORD HASHING HELPERS
// ============================================================================
function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(passcode, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function verifyEnvPasscode(candidate: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(envSecret).digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 15);
}

function isValidSlug(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(id);
}

function isValidDateStr(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date);
}

function isValidTimeStr(time: string): boolean {
  return /^\d{2}:\d{2}$/.test(time);
}

function todayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function planMonthlyFee(plan: SaaSPlan): number {
  if (plan === 'Enterprise') return 349;
  if (plan === 'Pro') return 189;
  return 99;
}

interface ClientAccount {
  key: string;
  unitId: string;
  clientPhone: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// IN-MEMORY STORE (Pre-Database Phase — Clean Repository Structure)
// ============================================================================
let claimedSuperAdminHash: string | null = null;
const sessions = new Map<string, SessionRecord>();

const units = new Map<string, InternalBarbershopUnit>();
const services = new Map<string, ServiceItem>();
const barbers = new Map<string, BarberProfile>();
const appointments = new Map<string, Appointment>();
const loyaltyLedger = new Map<string, LoyaltyRecord>();
const promotions = new Map<string, UnitPromotion>();
const clientAccounts = new Map<string, ClientAccount>();

function seedInitialData(): void {
  const nowIso = new Date().toISOString();
  const trialEndsIso = new Date(Date.now() + 20 * 86_400_000).toISOString();
  const today = todayDateStr();

  const initialUnits: InternalBarbershopUnit[] = [
    {
      id: 'barbearia-vikings',
      name: 'Barbearia Vikings',
      city: 'Palmas, TO',
      address: 'Quadra 104 Sul, Av. LO-03, Sala 12',
      phone: '(63) 99214-8820',
      plan: 'Pro',
      monthlyFee: 189,
      status: 'active',
      loyaltyTarget: 10,
      openHour: '09:00',
      closeHour: '20:00',
      slotIntervalMinutes: 30,
      heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
      licenseType: 'trial',
      trialEndsAt: trialEndsIso,
      lifetimePaidAmount: 0,
      passcodeHash: null,
      createdAt: nowIso,
    },
    {
      id: 'studio-navalha-club',
      name: 'Studio Navalha Club',
      city: 'São Paulo, SP',
      address: 'Rua Augusta, 1490 — Consolação',
      phone: '(11) 98421-3300',
      plan: 'Enterprise',
      monthlyFee: 349,
      status: 'active',
      loyaltyTarget: 8,
      openHour: '09:00',
      closeHour: '21:00',
      slotIntervalMinutes: 30,
      heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
      licenseType: 'trial',
      trialEndsAt: trialEndsIso,
      lifetimePaidAmount: 0,
      passcodeHash: null,
      createdAt: nowIso,
    },
    {
      id: 'dom-rafael-barber',
      name: 'Dom Rafael Barber',
      city: 'Goiânia, GO',
      address: 'Av. T-10, 820 — Setor Bueno',
      phone: '(62) 99105-7744',
      plan: 'Starter',
      monthlyFee: 99,
      status: 'active',
      loyaltyTarget: 10,
      openHour: '08:30',
      closeHour: '19:30',
      slotIntervalMinutes: 30,
      heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
      licenseType: 'trial',
      trialEndsAt: trialEndsIso,
      lifetimePaidAmount: 0,
      passcodeHash: null,
      createdAt: nowIso,
    },
  ];

  for (const unit of initialUnits) {
    units.set(unit.id, unit);
  }

  const initialServices: ServiceItem[] = [
    { id: 'srv-v-1', unitId: 'barbearia-vikings', name: 'Corte Degradê Navalhado', category: 'Cabelo', price: 55, durationMinutes: 45, active: true },
    { id: 'srv-v-2', unitId: 'barbearia-vikings', name: 'Barba Terapia Toalha Quente', category: 'Barba', price: 45, durationMinutes: 30, active: true },
    { id: 'srv-v-3', unitId: 'barbearia-vikings', name: 'Combo Vikings (Corte + Barba)', category: 'Combo', price: 90, durationMinutes: 60, active: true },
    { id: 'srv-v-4', unitId: 'barbearia-vikings', name: 'Sobrancelha na Navalha', category: 'Tratamento', price: 20, durationMinutes: 15, active: true },
    { id: 'srv-v-5', unitId: 'barbearia-vikings', name: 'Hidratação Capilar & Ozônio', category: 'Tratamento', price: 65, durationMinutes: 40, active: true },

    { id: 'srv-s-1', unitId: 'studio-navalha-club', name: 'Corte Executivo Tesoura', category: 'Cabelo', price: 75, durationMinutes: 45, active: true },
    { id: 'srv-s-2', unitId: 'studio-navalha-club', name: 'Barba Premium & Óleo Essencial', category: 'Barba', price: 55, durationMinutes: 30, active: true },
    { id: 'srv-s-3', unitId: 'studio-navalha-club', name: 'Combo Club Completo', category: 'Combo', price: 115, durationMinutes: 75, active: true },

    { id: 'srv-d-1', unitId: 'dom-rafael-barber', name: 'Corte Social / Clássico', category: 'Cabelo', price: 45, durationMinutes: 30, active: true },
    { id: 'srv-d-2', unitId: 'dom-rafael-barber', name: 'Barba Tradicional', category: 'Barba', price: 35, durationMinutes: 30, active: true },
    { id: 'srv-d-3', unitId: 'dom-rafael-barber', name: 'Combo Dom Rafael', category: 'Combo', price: 70, durationMinutes: 60, active: true },
  ];

  for (const s of initialServices) {
    services.set(s.id, s);
  }

  const initialBarbers: BarberProfile[] = [
    {
      id: 'brb-v-1',
      unitId: 'barbearia-vikings',
      name: 'Lucas Andrade',
      specialty: 'Degradê & Visagismo',
      avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
      commissionRate: 50,
      active: true,
    },
    {
      id: 'brb-v-2',
      unitId: 'barbearia-vikings',
      name: 'Rafael Costa',
      specialty: 'Fade Americano & Freestyle',
      avatarUrl: '/src/assets/images/barber_avatar_rafael_1795460942444.jpg',
      commissionRate: 50,
      active: true,
    },
    {
      id: 'brb-v-3',
      unitId: 'barbearia-vikings',
      name: 'Marcos Oliveira',
      specialty: 'Barba Terapia & Navalha',
      avatarUrl: '/src/assets/images/barber_avatar_marcos_1795460942827.jpg',
      commissionRate: 55,
      active: true,
    },
    {
      id: 'brb-s-1',
      unitId: 'studio-navalha-club',
      name: 'Henrique Moraes',
      specialty: 'Tesoura & Corte Clássico',
      avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
      commissionRate: 50,
      active: true,
    },
    {
      id: 'brb-s-2',
      unitId: 'studio-navalha-club',
      name: 'Thiago Nogueira',
      specialty: 'Barba & Pigmentação',
      avatarUrl: '/src/assets/images/barber_avatar_marcos_1795460942827.jpg',
      commissionRate: 50,
      active: true,
    },
    {
      id: 'brb-d-1',
      unitId: 'dom-rafael-barber',
      name: 'Rafael Mendes',
      specialty: 'Corte & Barba Clássica',
      avatarUrl: '/src/assets/images/barber_avatar_rafael_1795460942444.jpg',
      commissionRate: 60,
      active: true,
    },
  ];

  for (const b of initialBarbers) {
    barbers.set(b.id, b);
  }

  const initialAppointments: Appointment[] = [
    {
      id: 'apt-1001',
      unitId: 'barbearia-vikings',
      serviceId: 'srv-v-3',
      serviceName: 'Combo Vikings (Corte + Barba)',
      servicePrice: 90,
      durationMinutes: 60,
      barberId: 'brb-v-1',
      barberName: 'Lucas Andrade',
      clientName: 'Carlos Eduardo Silva',
      clientPhone: '63999123456',
      date: today,
      time: '10:00',
      status: 'completed',
      notes: 'Degradê baixo com acabamento natural',
      loyaltyAwarded: true,
      redeemedFreeCut: false,
      createdAt: nowIso,
    },
    {
      id: 'apt-1002',
      unitId: 'barbearia-vikings',
      serviceId: 'srv-v-1',
      serviceName: 'Corte Degradê Navalhado',
      servicePrice: 55,
      durationMinutes: 45,
      barberId: 'brb-v-2',
      barberName: 'Rafael Costa',
      clientName: 'Bruno Henrique',
      clientPhone: '63998811223',
      date: today,
      time: '14:00',
      status: 'confirmed',
      notes: '',
      loyaltyAwarded: false,
      redeemedFreeCut: false,
      createdAt: nowIso,
    },
    {
      id: 'apt-1003',
      unitId: 'barbearia-vikings',
      serviceId: 'srv-v-2',
      serviceName: 'Barba Terapia Toalha Quente',
      servicePrice: 45,
      durationMinutes: 30,
      barberId: 'brb-v-3',
      barberName: 'Marcos Oliveira',
      clientName: 'Felipe Vasconcelos',
      clientPhone: '63999445566',
      date: today,
      time: '15:30',
      status: 'confirmed',
      notes: 'Pele sensível, usar óleo calmante',
      loyaltyAwarded: false,
      redeemedFreeCut: false,
      createdAt: nowIso,
    },
    {
      id: 'apt-1004',
      unitId: 'studio-navalha-club',
      serviceId: 'srv-s-3',
      serviceName: 'Combo Club Completo',
      servicePrice: 115,
      durationMinutes: 75,
      barberId: 'brb-s-1',
      barberName: 'Henrique Moraes',
      clientName: 'Gustavo Alencar',
      clientPhone: '11991234455',
      date: today,
      time: '11:00',
      status: 'completed',
      notes: '',
      loyaltyAwarded: true,
      redeemedFreeCut: false,
      createdAt: nowIso,
    },
  ];

  for (const a of initialAppointments) {
    appointments.set(a.id, a);
  }

  const initialLoyalty: LoyaltyRecord[] = [
    {
      key: 'barbearia-vikings::63999123456',
      unitId: 'barbearia-vikings',
      clientPhone: '63999123456',
      clientName: 'Carlos Eduardo Silva',
      points: 7,
      totalCompletedCuts: 7,
      freeCutsRedeemed: 0,
      updatedAt: nowIso,
    },
    {
      key: 'barbearia-vikings::63998811223',
      unitId: 'barbearia-vikings',
      clientPhone: '63998811223',
      clientName: 'Bruno Henrique',
      points: 10,
      totalCompletedCuts: 10,
      freeCutsRedeemed: 0,
      updatedAt: nowIso,
    },
    {
      key: 'studio-navalha-club::11991234455',
      unitId: 'studio-navalha-club',
      clientPhone: '11991234455',
      clientName: 'Gustavo Alencar',
      points: 4,
      totalCompletedCuts: 4,
      freeCutsRedeemed: 0,
      updatedAt: nowIso,
    },
  ];

  for (const l of initialLoyalty) {
    loyaltyLedger.set(l.key, l);
  }

  const initialPromotions: UnitPromotion[] = [
    {
      id: 'prm-v-1',
      unitId: 'barbearia-vikings',
      title: 'Terça & Quarta do Combo',
      message: 'Combo Vikings (Corte + Barba Terapia com toalha quente) por R$ 80,00 agendando até 16h.',
      highlight: 'Promoção',
      active: true,
      createdAt: nowIso,
    },
    {
      id: 'prm-v-2',
      unitId: 'barbearia-vikings',
      title: 'Horário Estendido às Sextas',
      message: 'Atendimento especial até as 20h com cortesia de café espresso e cerveja artesanal.',
      highlight: 'Aviso',
      active: true,
      createdAt: nowIso,
    },
    {
      id: 'prm-s-1',
      unitId: 'studio-navalha-club',
      title: 'Programa Fidelidade 8 Cortes',
      message: 'Ao completar 8 atendimentos concluídos, seu próximo corte executivo é por nossa conta.',
      highlight: 'Fidelidade',
      active: true,
      createdAt: nowIso,
    },
    {
      id: 'prm-d-1',
      unitId: 'dom-rafael-barber',
      title: 'Combo Clássico de Sábado',
      message: 'Corte Social + Barba Tradicional com agendamento antecipado garantido sem fila.',
      highlight: 'Destaque',
      active: true,
      createdAt: nowIso,
    },
  ];

  for (const p of initialPromotions) {
    promotions.set(p.id, p);
  }
}

seedInitialData();

function toPublicUnit(unit: InternalBarbershopUnit): PublicBarbershopUnit {
  return {
    id: unit.id,
    name: unit.name,
    city: unit.city,
    address: unit.address,
    phone: unit.phone,
    plan: unit.plan,
    status: unit.status,
    loyaltyTarget: unit.loyaltyTarget,
    openHour: unit.openHour,
    closeHour: unit.closeHour,
    slotIntervalMinutes: unit.slotIntervalMinutes,
    heroImage: unit.heroImage,
    licenseType: unit.licenseType,
    trialEndsAt: unit.trialEndsAt,
    lifetimePaidAmount: unit.lifetimePaidAmount,
  };
}

function toAdminUnit(unit: InternalBarbershopUnit): AdminBarbershopUnit {
  const unitAppointments = Array.from(appointments.values()).filter((a) => a.unitId === unit.id);
  const completedRevenue = unitAppointments
    .filter((a) => a.status === 'completed')
    .reduce((sum, a) => sum + a.servicePrice, 0);

  return {
    ...toPublicUnit(unit),
    monthlyFee: unit.monthlyFee,
    hasPasscode: unit.passcodeHash !== null,
    appointmentsCount: unitAppointments.length,
    completedRevenue,
    createdAt: unit.createdAt,
  };
}

function createSession(role: UserRole, extra?: { unitId?: string; clientName?: string; clientPhone?: string }): SessionRecord {
  const token = crypto.randomBytes(32).toString('hex');
  const record: SessionRecord = {
    token,
    role,
    unitId: extra?.unitId,
    clientName: extra?.clientName,
    clientPhone: extra?.clientPhone,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  sessions.set(token, record);
  return record;
}

function requireRole(role: UserRole) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sessão não autenticada. Faça login novamente.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) {
      if (session) sessions.delete(token);
      res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
      return;
    }
    if (session.role !== role) {
      res.status(403).json({ error: 'Acesso negado para este perfil.' });
      return;
    }
    req.session = session;
    next();
  };
}

// ============================================================================
// EXPRESS SERVER & ROUTES
// ============================================================================
const app = express();
app.use(express.json({ limit: '256kb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'memory-store' });
});

// Logout
app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    sessions.delete(authHeader.slice(7).trim());
  }
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------
// PUBLIC UNIT CATALOG (NON-PII)
// ----------------------------------------------------------------------------
app.get('/api/public/units', (_req, res) => {
  const activeUnits = Array.from(units.values())
    .filter((u) => u.status === 'active')
    .map(toPublicUnit);
  res.json({ units: activeUnits });
});

app.get('/api/public/units/:unitId/catalog', (req, res) => {
  const unit = units.get(req.params.unitId);
  if (!unit || unit.status !== 'active') {
    res.status(404).json({ error: 'Barbearia não encontrada ou inativa.' });
    return;
  }
  const unitServices = Array.from(services.values()).filter((s) => s.unitId === unit.id && s.active);
  const unitBarbers = Array.from(barbers.values()).filter((b) => b.unitId === unit.id && b.active);
  const unitPromotions = Array.from(promotions.values())
    .filter((p) => p.unitId === unit.id && p.active)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({
    unit: toPublicUnit(unit),
    services: unitServices,
    barbers: unitBarbers,
    promotions: unitPromotions,
  });
});

app.get('/api/public/units/:unitId/occupied', (req, res) => {
  const unit = units.get(req.params.unitId);
  if (!unit || unit.status !== 'active') {
    res.status(404).json({ error: 'Barbearia não encontrada.' });
    return;
  }
  const date = typeof req.query.date === 'string' ? req.query.date : '';
  if (!isValidDateStr(date)) {
    res.status(400).json({ error: 'Data inválida (use YYYY-MM-DD).' });
    return;
  }
  const occupied = Array.from(appointments.values())
    .filter((a) => a.unitId === unit.id && a.date === date && a.status === 'confirmed')
    .map((a) => ({ barberId: a.barberId, time: a.time }));

  res.json({ occupied });
});

// ----------------------------------------------------------------------------
// CLIENT PORTAL AUTH & ENDPOINTS
// ----------------------------------------------------------------------------
app.post('/api/auth/client/register', (req, res) => {
  const { unitId, name, phone, password, email, birthDate, instagram, preferredStyle } = req.body ?? {};
  if (
    typeof unitId !== 'string' ||
    typeof name !== 'string' ||
    typeof phone !== 'string' ||
    typeof password !== 'string'
  ) {
    res.status(400).json({ error: 'Dados inválidos para cadastro do cliente.' });
    return;
  }
  const unit = units.get(unitId.trim());
  if (!unit || unit.status !== 'active') {
    res.status(404).json({ error: 'Barbearia do QR Code não está ativa no momento.' });
    return;
  }

  const cleanName = name.trim().slice(0, 80);
  const cleanPhone = normalizePhone(phone);
  const cleanPassword = password.trim();
  const cleanEmail = typeof email === 'string' ? email.trim().slice(0, 120) : '';
  const cleanBirthDate = typeof birthDate === 'string' && isValidDateStr(birthDate.trim()) ? birthDate.trim() : '';
  const cleanInstagram = typeof instagram === 'string' ? instagram.trim().slice(0, 60) : '';
  const cleanPreferredStyle = typeof preferredStyle === 'string' ? preferredStyle.trim().slice(0, 60) : '';

  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Informe seu nome completo.' });
    return;
  }
  if (cleanPhone.length < 10) {
    res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
    return;
  }
  if (cleanPassword.length < 4 || cleanPassword.length > 64) {
    res.status(400).json({ error: 'Crie uma senha com 4 a 64 caracteres.' });
    return;
  }

  const accountKey = `${unit.id}::${cleanPhone}`;
  if (clientAccounts.has(accountKey)) {
    res.status(409).json({
      error: 'Este WhatsApp já possui cadastro com senha nesta barbearia. Faça login com seu WhatsApp e senha.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  clientAccounts.set(accountKey, {
    key: accountKey,
    unitId: unit.id,
    clientPhone: cleanPhone,
    passwordHash: hashPasscode(cleanPassword),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const existingRecord = loyaltyLedger.get(accountKey);
  if (!existingRecord) {
    loyaltyLedger.set(accountKey, {
      key: accountKey,
      unitId: unit.id,
      clientPhone: cleanPhone,
      clientName: cleanName,
      clientEmail: cleanEmail || undefined,
      clientBirthDate: cleanBirthDate || undefined,
      clientInstagram: cleanInstagram || undefined,
      clientPreferredStyle: cleanPreferredStyle || undefined,
      points: 0,
      totalCompletedCuts: 0,
      freeCutsRedeemed: 0,
      updatedAt: nowIso,
    });
  } else {
    existingRecord.clientName = cleanName;
    if (cleanEmail) existingRecord.clientEmail = cleanEmail;
    if (cleanBirthDate) existingRecord.clientBirthDate = cleanBirthDate;
    if (cleanInstagram) existingRecord.clientInstagram = cleanInstagram;
    if (cleanPreferredStyle) existingRecord.clientPreferredStyle = cleanPreferredStyle;
    existingRecord.updatedAt = nowIso;
    loyaltyLedger.set(accountKey, existingRecord);
  }

  const profile = loyaltyLedger.get(accountKey)!;
  const session = createSession('client', {
    unitId: unit.id,
    clientName: profile.clientName,
    clientPhone: cleanPhone,
  });

  res.status(201).json({
    session: {
      token: session.token,
      role: session.role,
      unitId: unit.id,
      unitName: unit.name,
      clientName: profile.clientName,
      clientPhone: cleanPhone,
      clientEmail: profile.clientEmail,
      clientBirthDate: profile.clientBirthDate,
      clientInstagram: profile.clientInstagram,
      clientPreferredStyle: profile.clientPreferredStyle,
    },
  });
});

app.post('/api/auth/client/login', (req, res) => {
  const { phone, password, unitId } = req.body ?? {};
  if (typeof phone !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Informe seu WhatsApp cadastrado e sua senha.' });
    return;
  }

  const cleanPhone = normalizePhone(phone);
  const cleanPassword = password.trim();

  if (cleanPhone.length < 10) {
    res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
    return;
  }
  if (!cleanPassword) {
    res.status(400).json({ error: 'Informe sua senha.' });
    return;
  }

  if (typeof unitId === 'string' && unitId.trim()) {
    const unit = units.get(unitId.trim());
    if (!unit || unit.status !== 'active') {
      res.status(404).json({ error: 'Barbearia selecionada não está ativa no momento.' });
      return;
    }
    const account = clientAccounts.get(`${unit.id}::${cleanPhone}`);
    if (!account || !verifyPasscodeHash(cleanPassword, account.passwordHash)) {
      res.status(401).json({ error: 'WhatsApp ou senha incorretos para esta barbearia.' });
      return;
    }
    const profile = loyaltyLedger.get(account.key);
    const clientName = profile?.clientName ?? 'Cliente';
    const session = createSession('client', {
      unitId: unit.id,
      clientName,
      clientPhone: cleanPhone,
    });
    res.json({
      session: {
        token: session.token,
        role: session.role,
        unitId: unit.id,
        unitName: unit.name,
        clientName,
        clientPhone: cleanPhone,
        clientEmail: profile?.clientEmail,
        clientBirthDate: profile?.clientBirthDate,
        clientInstagram: profile?.clientInstagram,
        clientPreferredStyle: profile?.clientPreferredStyle,
      },
    });
    return;
  }

  const matchedUnits: InternalBarbershopUnit[] = [];
  for (const account of clientAccounts.values()) {
    if (account.clientPhone !== cleanPhone) continue;
    const unit = units.get(account.unitId);
    if (!unit || unit.status !== 'active') continue;
    if (verifyPasscodeHash(cleanPassword, account.passwordHash)) {
      matchedUnits.push(unit);
    }
  }

  if (matchedUnits.length === 0) {
    res.status(401).json({
      error: 'WhatsApp ou senha incorretos. Para primeiro acesso, acesse pelo QR Code da sua barbearia.',
    });
    return;
  }

  if (matchedUnits.length > 1) {
    res.status(409).json({
      error: 'Você possui cadastro em mais de uma barbearia. Selecione qual deseja acessar.',
      requiresUnitSelection: true,
      units: matchedUnits.map((u) => ({ id: u.id, name: u.name, city: u.city })),
    });
    return;
  }

  const targetUnit = matchedUnits[0];
  const profile = loyaltyLedger.get(`${targetUnit.id}::${cleanPhone}`);
  const clientName = profile?.clientName ?? 'Cliente';
  const session = createSession('client', {
    unitId: targetUnit.id,
    clientName,
    clientPhone: cleanPhone,
  });

  res.json({
    session: {
      token: session.token,
      role: session.role,
      unitId: targetUnit.id,
      unitName: targetUnit.name,
      clientName,
      clientPhone: cleanPhone,
      clientEmail: profile?.clientEmail,
      clientBirthDate: profile?.clientBirthDate,
      clientInstagram: profile?.clientInstagram,
      clientPreferredStyle: profile?.clientPreferredStyle,
    },
  });
});

app.get('/api/client/portal', requireRole('client'), (req: AuthedRequest, res) => {
  const session = req.session!;
  const unit = units.get(session.unitId!);
  if (!unit || unit.status !== 'active') {
    res.status(404).json({ error: 'Barbearia indisponível.' });
    return;
  }
  const loyaltyKey = `${unit.id}::${session.clientPhone}`;
  const loyalty = loyaltyLedger.get(loyaltyKey) ?? {
    key: loyaltyKey,
    unitId: unit.id,
    clientPhone: session.clientPhone!,
    clientName: session.clientName!,
    points: 0,
    totalCompletedCuts: 0,
    freeCutsRedeemed: 0,
    updatedAt: new Date().toISOString(),
  };

  const myAppointments = Array.from(appointments.values())
    .filter((a) => a.unitId === unit.id && a.clientPhone === session.clientPhone)
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  const unitServices = Array.from(services.values()).filter((s) => s.unitId === unit.id && s.active);
  const unitBarbers = Array.from(barbers.values()).filter((b) => b.unitId === unit.id && b.active);
  const unitPromotions = Array.from(promotions.values())
    .filter((p) => p.unitId === unit.id && p.active)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    unit: toPublicUnit(unit),
    services: unitServices,
    barbers: unitBarbers,
    loyalty,
    appointments: myAppointments,
    promotions: unitPromotions,
  });
});

app.post('/api/client/appointments', requireRole('client'), (req: AuthedRequest, res) => {
  const session = req.session!;
  const unit = units.get(session.unitId!);
  if (!unit || unit.status !== 'active') {
    res.status(403).json({ error: 'Esta barbearia não está aceitando agendamentos.' });
    return;
  }
  const { serviceId, barberId, date, time, notes, redeemFreeCut } = req.body ?? {};
  if (typeof serviceId !== 'string' || typeof barberId !== 'string' || typeof date !== 'string' || typeof time !== 'string') {
    res.status(400).json({ error: 'Selecione serviço, barbeiro, data e horário.' });
    return;
  }
  if (!isValidDateStr(date) || !isValidTimeStr(time)) {
    res.status(400).json({ error: 'Formato de data ou horário inválido.' });
    return;
  }
  const service = services.get(serviceId);
  if (!service || service.unitId !== unit.id || !service.active) {
    res.status(404).json({ error: 'Serviço selecionado não encontrado.' });
    return;
  }
  const barber = barbers.get(barberId);
  if (!barber || barber.unitId !== unit.id || !barber.active) {
    res.status(404).json({ error: 'Barbeiro selecionado não encontrado.' });
    return;
  }

  const conflict = Array.from(appointments.values()).find(
    (a) =>
      a.unitId === unit.id &&
      a.barberId === barber.id &&
      a.date === date &&
      a.time === time &&
      a.status === 'confirmed'
  );
  if (conflict) {
    res.status(409).json({ error: 'Este horário já foi reservado. Escolha outro horário disponível.' });
    return;
  }

  let appliedFreeCut = false;
  const loyaltyKey = `${unit.id}::${session.clientPhone}`;
  const loyalty = loyaltyLedger.get(loyaltyKey);

  if (redeemFreeCut === true) {
    if (!loyalty || loyalty.points < unit.loyaltyTarget) {
      res.status(400).json({ error: 'Saldo de fidelidade insuficiente para resgate.' });
      return;
    }
    loyalty.points -= unit.loyaltyTarget;
    loyalty.freeCutsRedeemed += 1;
    loyalty.updatedAt = new Date().toISOString();
    loyaltyLedger.set(loyaltyKey, loyalty);
    appliedFreeCut = true;
  }

  const appointment: Appointment = {
    id: `apt-${crypto.randomBytes(4).toString('hex')}`,
    unitId: unit.id,
    serviceId: service.id,
    serviceName: service.name,
    servicePrice: appliedFreeCut ? 0 : service.price,
    durationMinutes: service.durationMinutes,
    barberId: barber.id,
    barberName: barber.name,
    clientName: session.clientName!,
    clientPhone: session.clientPhone!,
    date,
    time,
    status: 'confirmed',
    notes: typeof notes === 'string' ? notes.trim().slice(0, 240) : '',
    loyaltyAwarded: false,
    redeemedFreeCut: appliedFreeCut,
    createdAt: new Date().toISOString(),
  };

  appointments.set(appointment.id, appointment);
  res.status(201).json({ appointment, loyalty: loyalty ?? null });
});

app.post('/api/client/appointments/:id/cancel', requireRole('client'), (req: AuthedRequest, res) => {
  const session = req.session!;
  const apt = appointments.get(req.params.id);
  if (!apt || apt.unitId !== session.unitId || apt.clientPhone !== session.clientPhone) {
    res.status(404).json({ error: 'Agendamento não encontrado.' });
    return;
  }
  if (apt.status !== 'confirmed') {
    res.status(400).json({ error: 'Apenas agendamentos confirmados podem ser cancelados.' });
    return;
  }
  apt.status = 'cancelled';
  if (apt.redeemedFreeCut) {
    const unit = units.get(apt.unitId);
    const loyaltyKey = `${apt.unitId}::${apt.clientPhone}`;
    const loyalty = loyaltyLedger.get(loyaltyKey);
    if (loyalty && unit) {
      loyalty.points += unit.loyaltyTarget;
      loyalty.freeCutsRedeemed = Math.max(0, loyalty.freeCutsRedeemed - 1);
      loyalty.updatedAt = new Date().toISOString();
      loyaltyLedger.set(loyaltyKey, loyalty);
    }
  }
  appointments.set(apt.id, apt);
  res.json({ appointment: apt });
});

// ----------------------------------------------------------------------------
// BARBERSHOP OWNER / BARBER AUTH & DASHBOARD ENDPOINTS
// ----------------------------------------------------------------------------
app.get('/api/auth/barber/status', (req, res) => {
  const unitId = typeof req.query.unitId === 'string' ? req.query.unitId.trim() : '';
  if (!unitId) {
    res.status(400).json({ error: 'Informe o ID da barbearia.' });
    return;
  }
  const unit = units.get(unitId);
  if (!unit) {
    res.json({ exists: false, hasPasscode: false });
    return;
  }
  res.json({
    exists: true,
    name: unit.name,
    status: unit.status,
    hasPasscode: unit.passcodeHash !== null,
  });
});

app.post('/api/auth/barber/claim', (req, res) => {
  const { unitId, passcode } = req.body ?? {};
  if (typeof unitId !== 'string' || typeof passcode !== 'string') {
    res.status(400).json({ error: 'Dados inválidos.' });
    return;
  }
  const unit = units.get(unitId.trim());
  if (!unit) {
    res.status(404).json({ error: 'Barbearia não encontrada.' });
    return;
  }
  if (unit.status === 'suspended') {
    res.status(403).json({ error: 'Unidade suspensa. Regularize seu contrato SaaS com o Super Admin.' });
    return;
  }
  if (unit.passcodeHash !== null) {
    res.status(409).json({ error: 'Esta barbearia já possui senha configurada. Use o login padrão.' });
    return;
  }
  const cleanPass = passcode.trim();
  if (cleanPass.length < 4 || cleanPass.length > 64) {
    res.status(400).json({ error: 'A senha de acesso deve ter entre 4 e 64 caracteres.' });
    return;
  }
  unit.passcodeHash = hashPasscode(cleanPass);
  units.set(unit.id, unit);

  const session = createSession('barber', { unitId: unit.id });
  res.json({
    session: {
      token: session.token,
      role: session.role,
      unitId: unit.id,
      unitName: unit.name,
    },
  });
});

app.post('/api/auth/barber/login', (req, res) => {
  const { unitId, passcode } = req.body ?? {};
  if (typeof unitId !== 'string' || typeof passcode !== 'string') {
    res.status(400).json({ error: 'Informe o ID da barbearia e a senha.' });
    return;
  }
  const unit = units.get(unitId.trim());
  if (!unit) {
    res.status(401).json({ error: 'ID da barbearia ou senha inválidos.' });
    return;
  }
  if (unit.status === 'suspended') {
    res.status(403).json({ error: 'Licença suspensa pelo administrador SaaS.' });
    return;
  }
  if (!unit.passcodeHash) {
    res.status(400).json({ error: 'Esta unidade ainda não definiu uma senha inicial.' });
    return;
  }
  if (!verifyPasscodeHash(passcode.trim(), unit.passcodeHash)) {
    res.status(401).json({ error: 'ID da barbearia ou senha inválidos.' });
    return;
  }
  const session = createSession('barber', { unitId: unit.id });
  res.json({
    session: {
      token: session.token,
      role: session.role,
      unitId: unit.id,
      unitName: unit.name,
    },
  });
});

app.get('/api/barber/dashboard', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const unit = units.get(unitId);
  if (!unit) {
    res.status(404).json({ error: 'Unidade não encontrada.' });
    return;
  }
  const unitServices = Array.from(services.values()).filter((s) => s.unitId === unitId);
  const unitBarbers = Array.from(barbers.values()).filter((b) => b.unitId === unitId);
  const unitAppointments = Array.from(appointments.values())
    .filter((a) => a.unitId === unitId)
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const unitLoyalty = Array.from(loyaltyLedger.values())
    .filter((l) => l.unitId === unitId)
    .sort((a, b) => b.points - a.points);
  const unitPromotions = Array.from(promotions.values())
    .filter((p) => p.unitId === unitId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    unit: toPublicUnit(unit),
    services: unitServices,
    barbers: unitBarbers,
    appointments: unitAppointments,
    loyalty: unitLoyalty,
    promotions: unitPromotions,
  });
});

app.post('/api/barber/appointments', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const unit = units.get(unitId);
  if (!unit) {
    res.status(404).json({ error: 'Unidade não encontrada.' });
    return;
  }
  const { serviceId, barberId, clientName, clientPhone, date, time, notes } = req.body ?? {};
  if (
    typeof serviceId !== 'string' ||
    typeof barberId !== 'string' ||
    typeof clientName !== 'string' ||
    typeof clientPhone !== 'string' ||
    typeof date !== 'string' ||
    typeof time !== 'string'
  ) {
    res.status(400).json({ error: 'Preencha todos os campos obrigatórios.' });
    return;
  }
  if (!isValidDateStr(date) || !isValidTimeStr(time)) {
    res.status(400).json({ error: 'Data ou horário inválido.' });
    return;
  }
  const service = services.get(serviceId);
  const barber = barbers.get(barberId);
  if (!service || service.unitId !== unitId || !barber || barber.unitId !== unitId) {
    res.status(404).json({ error: 'Serviço ou barbeiro não pertencem a esta unidade.' });
    return;
  }
  const cleanName = clientName.trim().slice(0, 80);
  const cleanPhone = normalizePhone(clientPhone);
  if (cleanName.length < 2 || cleanPhone.length < 8) {
    res.status(400).json({ error: 'Informe nome e telefone válidos para o cliente.' });
    return;
  }
  const conflict = Array.from(appointments.values()).find(
    (a) => a.unitId === unitId && a.barberId === barberId && a.date === date && a.time === time && a.status === 'confirmed'
  );
  if (conflict) {
    res.status(409).json({ error: 'Já existe um agendamento confirmado para este barbeiro neste horário.' });
    return;
  }

  const appointment: Appointment = {
    id: `apt-${crypto.randomBytes(4).toString('hex')}`,
    unitId,
    serviceId: service.id,
    serviceName: service.name,
    servicePrice: service.price,
    durationMinutes: service.durationMinutes,
    barberId: barber.id,
    barberName: barber.name,
    clientName: cleanName,
    clientPhone: cleanPhone,
    date,
    time,
    status: 'confirmed',
    notes: typeof notes === 'string' ? notes.trim().slice(0, 240) : '',
    loyaltyAwarded: false,
    redeemedFreeCut: false,
    createdAt: new Date().toISOString(),
  };

  appointments.set(appointment.id, appointment);
  res.status(201).json({ appointment });
});

app.patch('/api/barber/appointments/:id/status', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const apt = appointments.get(req.params.id);
  if (!apt || apt.unitId !== unitId) {
    res.status(404).json({ error: 'Agendamento não encontrado.' });
    return;
  }
  const { status } = req.body ?? {};
  const allowed: AppointmentStatus[] = ['confirmed', 'completed', 'cancelled', 'no_show'];
  if (!allowed.includes(status)) {
    res.status(400).json({ error: 'Status inválido.' });
    return;
  }

  apt.status = status;

  if (status === 'completed' && !apt.loyaltyAwarded) {
    apt.loyaltyAwarded = true;
    const loyaltyKey = `${unitId}::${apt.clientPhone}`;
    const existing = loyaltyLedger.get(loyaltyKey);
    if (existing) {
      existing.points += 1;
      existing.totalCompletedCuts += 1;
      existing.clientName = apt.clientName;
      existing.updatedAt = new Date().toISOString();
      loyaltyLedger.set(loyaltyKey, existing);
    } else {
      loyaltyLedger.set(loyaltyKey, {
        key: loyaltyKey,
        unitId,
        clientPhone: apt.clientPhone,
        clientName: apt.clientName,
        points: 1,
        totalCompletedCuts: 1,
        freeCutsRedeemed: 0,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  appointments.set(apt.id, apt);
  res.json({ appointment: apt });
});

app.post('/api/barber/services', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const { name, category, price, durationMinutes } = req.body ?? {};
  const validCategories: ServiceCategory[] = ['Cabelo', 'Barba', 'Combo', 'Tratamento'];
  if (
    typeof name !== 'string' ||
    !validCategories.includes(category) ||
    typeof price !== 'number' ||
    typeof durationMinutes !== 'number'
  ) {
    res.status(400).json({ error: 'Dados do serviço inválidos.' });
    return;
  }
  const cleanName = name.trim().slice(0, 80);
  if (cleanName.length < 2 || price < 0 || price > 10000 || durationMinutes < 5 || durationMinutes > 360) {
    res.status(400).json({ error: 'Verifique nome, preço e duração do serviço.' });
    return;
  }
  const service: ServiceItem = {
    id: `srv-${crypto.randomBytes(4).toString('hex')}`,
    unitId,
    name: cleanName,
    category,
    price: Number(price.toFixed(2)),
    durationMinutes: Math.round(durationMinutes),
    active: true,
  };
  services.set(service.id, service);
  res.status(201).json({ service });
});

app.patch('/api/barber/services/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const service = services.get(req.params.id);
  if (!service || service.unitId !== unitId) {
    res.status(404).json({ error: 'Serviço não encontrado.' });
    return;
  }
  const { name, category, price, durationMinutes, active } = req.body ?? {};
  const validCategories: ServiceCategory[] = ['Cabelo', 'Barba', 'Combo', 'Tratamento'];
  if (typeof name === 'string' && name.trim().length >= 2) service.name = name.trim().slice(0, 80);
  if (validCategories.includes(category)) service.category = category;
  if (typeof price === 'number' && price >= 0 && price <= 10000) service.price = Number(price.toFixed(2));
  if (typeof durationMinutes === 'number' && durationMinutes >= 5 && durationMinutes <= 360) {
    service.durationMinutes = Math.round(durationMinutes);
  }
  if (typeof active === 'boolean') service.active = active;
  services.set(service.id, service);
  res.json({ service });
});

app.delete('/api/barber/services/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const service = services.get(req.params.id);
  if (!service || service.unitId !== unitId) {
    res.status(404).json({ error: 'Serviço não encontrado.' });
    return;
  }
  services.delete(service.id);
  res.json({ ok: true });
});

app.post('/api/barber/barbers', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const { name, specialty, commissionRate } = req.body ?? {};
  if (typeof name !== 'string' || typeof specialty !== 'string') {
    res.status(400).json({ error: 'Informe nome e especialidade do profissional.' });
    return;
  }
  const cleanName = name.trim().slice(0, 60);
  const cleanSpec = specialty.trim().slice(0, 80);
  const rate = typeof commissionRate === 'number' ? Math.min(100, Math.max(0, Math.round(commissionRate))) : 50;
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Nome inválido.' });
    return;
  }
  const defaultAvatars = [
    '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
    '/src/assets/images/barber_avatar_rafael_1795460942444.jpg',
    '/src/assets/images/barber_avatar_marcos_1795460942827.jpg',
  ];
  const existingCount = Array.from(barbers.values()).filter((b) => b.unitId === unitId).length;
  const barber: BarberProfile = {
    id: `brb-${crypto.randomBytes(4).toString('hex')}`,
    unitId,
    name: cleanName,
    specialty: cleanSpec || 'Corte & Barba',
    avatarUrl: defaultAvatars[existingCount % defaultAvatars.length],
    commissionRate: rate,
    active: true,
  };
  barbers.set(barber.id, barber);
  res.status(201).json({ barber });
});

app.patch('/api/barber/barbers/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const barber = barbers.get(req.params.id);
  if (!barber || barber.unitId !== unitId) {
    res.status(404).json({ error: 'Profissional não encontrado.' });
    return;
  }
  const { name, specialty, commissionRate, active } = req.body ?? {};
  if (typeof name === 'string' && name.trim().length >= 2) barber.name = name.trim().slice(0, 60);
  if (typeof specialty === 'string' && specialty.trim().length >= 2) barber.specialty = specialty.trim().slice(0, 80);
  if (typeof commissionRate === 'number') barber.commissionRate = Math.min(100, Math.max(0, Math.round(commissionRate)));
  if (typeof active === 'boolean') barber.active = active;
  barbers.set(barber.id, barber);
  res.json({ barber });
});

app.delete('/api/barber/barbers/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const barber = barbers.get(req.params.id);
  if (!barber || barber.unitId !== unitId) {
    res.status(404).json({ error: 'Profissional não encontrado.' });
    return;
  }
  barbers.delete(barber.id);
  res.json({ ok: true });
});

app.post('/api/barber/loyalty/adjust', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const unit = units.get(unitId);
  if (!unit) {
    res.status(404).json({ error: 'Unidade não encontrada.' });
    return;
  }
  const { clientPhone, action } = req.body ?? {};
  if (typeof clientPhone !== 'string' || (action !== 'add' && action !== 'redeem')) {
    res.status(400).json({ error: 'Parâmetros de fidelidade inválidos.' });
    return;
  }
  const key = `${unitId}::${normalizePhone(clientPhone)}`;
  const record = loyaltyLedger.get(key);
  if (!record) {
    res.status(404).json({ error: 'Cliente não encontrado no programa de fidelidade.' });
    return;
  }
  if (action === 'add') {
    record.points += 1;
    record.totalCompletedCuts += 1;
  } else {
    if (record.points < unit.loyaltyTarget) {
      res.status(400).json({ error: `Cliente precisa de pelo menos ${unit.loyaltyTarget} pontos para resgatar.` });
      return;
    }
    record.points -= unit.loyaltyTarget;
    record.freeCutsRedeemed += 1;
  }
  record.updatedAt = new Date().toISOString();
  loyaltyLedger.set(key, record);
  res.json({ record });
});

app.patch('/api/barber/unit', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const unit = units.get(unitId);
  if (!unit) {
    res.status(404).json({ error: 'Unidade não encontrada.' });
    return;
  }
  const { name, city, address, phone, loyaltyTarget, openHour, closeHour, newPasscode } = req.body ?? {};
  if (typeof name === 'string' && name.trim().length >= 2) unit.name = name.trim().slice(0, 80);
  if (typeof city === 'string' && city.trim().length >= 2) unit.city = city.trim().slice(0, 80);
  if (typeof address === 'string' && address.trim().length >= 2) unit.address = address.trim().slice(0, 140);
  if (typeof phone === 'string' && phone.trim().length >= 6) unit.phone = phone.trim().slice(0, 24);
  if (typeof loyaltyTarget === 'number' && loyaltyTarget >= 3 && loyaltyTarget <= 30) {
    unit.loyaltyTarget = Math.round(loyaltyTarget);
  }
  if (typeof openHour === 'string' && isValidTimeStr(openHour)) unit.openHour = openHour;
  if (typeof closeHour === 'string' && isValidTimeStr(closeHour)) unit.closeHour = closeHour;
  if (typeof newPasscode === 'string' && newPasscode.trim().length > 0) {
    if (newPasscode.trim().length < 4 || newPasscode.trim().length > 64) {
      res.status(400).json({ error: 'Nova senha deve ter entre 4 e 64 caracteres.' });
      return;
    }
    unit.passcodeHash = hashPasscode(newPasscode.trim());
  }
  units.set(unit.id, unit);
  res.json({ unit: toPublicUnit(unit) });
});

app.post('/api/barber/promotions', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const { title, message, highlight } = req.body ?? {};
  if (typeof title !== 'string' || typeof message !== 'string') {
    res.status(400).json({ error: 'Informe título e mensagem do aviso.' });
    return;
  }
  const cleanTitle = title.trim().slice(0, 80);
  const cleanMessage = message.trim().slice(0, 240);
  const cleanHighlight = typeof highlight === 'string' ? highlight.trim().slice(0, 32) : 'Aviso';
  if (cleanTitle.length < 3 || cleanMessage.length < 5) {
    res.status(400).json({ error: 'Título e mensagem devem ter conteúdo válido.' });
    return;
  }
  const promo: UnitPromotion = {
    id: `prm-${crypto.randomBytes(4).toString('hex')}`,
    unitId,
    title: cleanTitle,
    message: cleanMessage,
    highlight: cleanHighlight || 'Aviso',
    active: true,
    createdAt: new Date().toISOString(),
  };
  promotions.set(promo.id, promo);
  res.status(201).json({ promotion: promo });
});

app.patch('/api/barber/promotions/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const promo = promotions.get(req.params.id);
  if (!promo || promo.unitId !== unitId) {
    res.status(404).json({ error: 'Aviso ou promoção não encontrado.' });
    return;
  }
  const { title, message, highlight, active } = req.body ?? {};
  if (typeof title === 'string' && title.trim().length >= 3) promo.title = title.trim().slice(0, 80);
  if (typeof message === 'string' && message.trim().length >= 5) promo.message = message.trim().slice(0, 240);
  if (typeof highlight === 'string') promo.highlight = highlight.trim().slice(0, 32) || 'Aviso';
  if (typeof active === 'boolean') promo.active = active;
  promotions.set(promo.id, promo);
  res.json({ promotion: promo });
});

app.delete('/api/barber/promotions/:id', requireRole('barber'), (req: AuthedRequest, res) => {
  const unitId = req.session!.unitId!;
  const promo = promotions.get(req.params.id);
  if (!promo || promo.unitId !== unitId) {
    res.status(404).json({ error: 'Aviso ou promoção não encontrado.' });
    return;
  }
  promotions.delete(promo.id);
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------
// SUPER ADMIN SAAS CONTROL ENDPOINTS
// ----------------------------------------------------------------------------
function isSuperAdminConfigured(): boolean {
  const envPass = process.env.SUPERADMIN_PASSCODE?.trim();
  return Boolean(envPass && envPass.length > 0) || claimedSuperAdminHash !== null;
}

app.get('/api/auth/superadmin/status', (_req, res) => {
  res.json({
    configured: isSuperAdminConfigured(),
    envManaged: Boolean(process.env.SUPERADMIN_PASSCODE?.trim()),
  });
});

app.post('/api/auth/superadmin/claim', (req, res) => {
  if (isSuperAdminConfigured()) {
    res.status(409).json({ error: 'Chave Mestra Super Admin já foi configurada.' });
    return;
  }
  const { passcode } = req.body ?? {};
  if (typeof passcode !== 'string' || passcode.trim().length < 6 || passcode.trim().length > 64) {
    res.status(400).json({ error: 'A chave mestra deve ter entre 6 e 64 caracteres.' });
    return;
  }
  claimedSuperAdminHash = hashPasscode(passcode.trim());
  const session = createSession('superadmin');
  res.json({
    session: {
      token: session.token,
      role: session.role,
    },
  });
});

app.post('/api/auth/superadmin/login', (req, res) => {
  if (!isSuperAdminConfigured()) {
    res.status(400).json({ error: 'Configure a Chave Mestra inicial primeiro.' });
    return;
  }
  const { passcode } = req.body ?? {};
  if (typeof passcode !== 'string' || passcode.trim().length === 0) {
    res.status(400).json({ error: 'Informe a chave mestra.' });
    return;
  }
  const clean = passcode.trim();
  const envPass = process.env.SUPERADMIN_PASSCODE?.trim();
  let valid = false;
  if (envPass && envPass.length > 0) {
    valid = verifyEnvPasscode(clean, envPass);
  } else if (claimedSuperAdminHash) {
    valid = verifyPasscodeHash(clean, claimedSuperAdminHash);
  }

  if (!valid) {
    res.status(401).json({ error: 'Chave Mestra inválida.' });
    return;
  }
  const session = createSession('superadmin');
  res.json({
    session: {
      token: session.token,
      role: session.role,
    },
  });
});

app.get('/api/admin/overview', requireRole('superadmin'), (_req, res) => {
  const adminUnits = Array.from(units.values()).map(toAdminUnit);
  const allAppointments = Array.from(appointments.values());
  const activeUnits = adminUnits.filter((u) => u.status === 'active');
  const mrr = activeUnits.reduce((sum, u) => sum + u.monthlyFee, 0);
  const gmv = allAppointments
    .filter((a) => a.status === 'completed')
    .reduce((sum, a) => sum + a.servicePrice, 0);

  res.json({
    units: adminUnits,
    metrics: {
      totalUnits: adminUnits.length,
      activeUnits: activeUnits.length,
      mrr,
      totalAppointments: allAppointments.length,
      platformGmv: gmv,
    },
  });
});

app.post('/api/admin/units', requireRole('superadmin'), (req, res) => {
  const { id, name, city, address, phone, plan, initialPasscode } = req.body ?? {};
  if (typeof id !== 'string' || typeof name !== 'string' || typeof city !== 'string') {
    res.status(400).json({ error: 'Informe ID (slug), nome e cidade da barbearia.' });
    return;
  }
  const slug = id.trim().toLowerCase();
  if (!isValidSlug(slug)) {
    res.status(400).json({ error: 'Slug inválido. Use apenas letras minúsculas, números e hífens (ex: minha-barbearia).' });
    return;
  }
  if (units.has(slug)) {
    res.status(409).json({ error: 'Já existe uma barbearia com este ID.' });
    return;
  }
  const validPlan: SaaSPlan = plan === 'Enterprise' || plan === 'Pro' ? plan : 'Starter';
  let passcodeHash: string | null = null;
  if (typeof initialPasscode === 'string' && initialPasscode.trim().length > 0) {
    if (initialPasscode.trim().length < 4 || initialPasscode.trim().length > 64) {
      res.status(400).json({ error: 'A senha inicial da unidade deve ter entre 4 e 64 caracteres.' });
      return;
    }
    passcodeHash = hashPasscode(initialPasscode.trim());
  }

  const newUnit: InternalBarbershopUnit = {
    id: slug,
    name: name.trim().slice(0, 80),
    city: city.trim().slice(0, 80),
    address: typeof address === 'string' && address.trim() ? address.trim().slice(0, 140) : 'Endereço a configurar',
    phone: typeof phone === 'string' && phone.trim() ? phone.trim().slice(0, 24) : '(00) 00000-0000',
    plan: validPlan,
    monthlyFee: planMonthlyFee(validPlan),
    status: 'active',
    loyaltyTarget: 10,
    openHour: '09:00',
    closeHour: '20:00',
    slotIntervalMinutes: 30,
    heroImage: '/src/assets/images/barber_studio_hero_1795460941942.jpg',
    licenseType: 'trial',
    trialEndsAt: new Date(Date.now() + 20 * 86_400_000).toISOString(),
    lifetimePaidAmount: 0,
    passcodeHash,
    createdAt: new Date().toISOString(),
  };

  units.set(newUnit.id, newUnit);

  // Starter service & barber so the new tenant is immediately bookable
  const starterServiceId = `srv-${crypto.randomBytes(3).toString('hex')}`;
  services.set(starterServiceId, {
    id: starterServiceId,
    unitId: newUnit.id,
    name: 'Corte Clássico / Degradê',
    category: 'Cabelo',
    price: 50,
    durationMinutes: 45,
    active: true,
  });
  const starterBarberId = `brb-${crypto.randomBytes(3).toString('hex')}`;
  barbers.set(starterBarberId, {
    id: starterBarberId,
    unitId: newUnit.id,
    name: 'Barbeiro Titular',
    specialty: 'Corte & Barba',
    avatarUrl: '/src/assets/images/barber_avatar_lucas_1795460941192.jpg',
    commissionRate: 50,
    active: true,
  });

  res.status(201).json({ unit: toAdminUnit(newUnit) });
});

app.patch('/api/admin/units/:unitId', requireRole('superadmin'), (req, res) => {
  const unit = units.get(req.params.unitId);
  if (!unit) {
    res.status(404).json({ error: 'Barbearia não encontrada.' });
    return;
  }
  const { status, plan, newPasscode } = req.body ?? {};
  if (status === 'active' || status === 'suspended') {
    unit.status = status as UnitStatus;
  }
  if (plan === 'Starter' || plan === 'Pro' || plan === 'Enterprise') {
    unit.plan = plan;
    unit.monthlyFee = planMonthlyFee(plan);
  }
  if (typeof newPasscode === 'string' && newPasscode.trim().length > 0) {
    if (newPasscode.trim().length < 4 || newPasscode.trim().length > 64) {
      res.status(400).json({ error: 'Senha deve ter entre 4 e 64 caracteres.' });
      return;
    }
    unit.passcodeHash = hashPasscode(newPasscode.trim());
  } else if (newPasscode === null) {
    unit.passcodeHash = null;
  }
  units.set(unit.id, unit);
  res.json({ unit: toAdminUnit(unit) });
});

app.delete('/api/admin/units/:unitId', requireRole('superadmin'), (req, res) => {
  const unitId = req.params.unitId;
  if (!units.has(unitId)) {
    res.status(404).json({ error: 'Barbearia não encontrada.' });
    return;
  }
  units.delete(unitId);
  for (const [k, s] of services.entries()) if (s.unitId === unitId) services.delete(k);
  for (const [k, b] of barbers.entries()) if (b.unitId === unitId) barbers.delete(k);
  for (const [k, a] of appointments.entries()) if (a.unitId === unitId) appointments.delete(k);
  for (const [k, l] of loyaltyLedger.entries()) if (l.unitId === unitId) loyaltyLedger.delete(k);
  for (const [k, p] of promotions.entries()) if (p.unitId === unitId) promotions.delete(k);
  for (const [k, c] of clientAccounts.entries()) if (c.unitId === unitId) clientAccounts.delete(k);
  for (const [t, s] of sessions.entries()) if (s.unitId === unitId) sessions.delete(t);
  res.json({ ok: true });
});

// ============================================================================
// VITE DEV MIDDLEWARE / STATIC PRODUCTION SERVING
// ============================================================================
async function startServer() {
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`HubBarber server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HubBarber server:', err);
  process.exit(1);
});
