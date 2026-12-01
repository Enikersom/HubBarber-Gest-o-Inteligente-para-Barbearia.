export type UserRole = 'client' | 'barber' | 'superadmin';

export type SaaSPlan = 'Starter' | 'Pro' | 'Enterprise';

export type LicenseType = 'trial' | 'rental' | 'lifetime';

export type UnitStatus = 'active' | 'suspended';

export const TRIAL_DAYS = 20;
export const LIFETIME_PRICE_BRL = 4000;

export type ServiceCategory = 'Cabelo' | 'Barba' | 'Combo' | 'Tratamento';

export type AppointmentStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';

export interface PublicBarbershopUnit {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  plan: SaaSPlan;
  status: UnitStatus;
  loyaltyTarget: number;
  openHour: string;
  closeHour: string;
  slotIntervalMinutes: number;
  heroImage: string;
  ownerUid?: string | null;
  ownerEmail?: string | null;
  ownerAuthorized?: boolean;
  licenseType: LicenseType;
  trialEndsAt: string | null;
  lifetimePaidAmount: number;
  requestedLicenseType?: 'rental' | 'lifetime' | null;
  requestedPlan?: SaaSPlan | null;
  requestedAt?: string | null;
}

export interface AdminBarbershopUnit extends PublicBarbershopUnit {
  monthlyFee: number;
  hasPasscode: boolean;
  appointmentsCount: number;
  completedRevenue: number;
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  unitId: string;
  unitOwnerUid?: string | null;
  name: string;
  category: ServiceCategory;
  price: number;
  durationMinutes: number;
  active: boolean;
}

export interface BarberProfile {
  id: string;
  unitId: string;
  unitOwnerUid?: string | null;
  name: string;
  specialty: string;
  avatarUrl: string;
  commissionRate: number;
  active: boolean;
}

export interface Appointment {
  id: string;
  unitId: string;
  unitOwnerUid?: string | null;
  clientUid?: string | null;
  serviceId: string;
  serviceName: string;
  servicePrice: number;
  durationMinutes: number;
  barberId: string;
  barberName: string;
  clientName: string;
  clientPhone: string;
  date: string;
  time: string;
  status: AppointmentStatus;
  notes: string;
  loyaltyAwarded: boolean;
  redeemedFreeCut: boolean;
  createdAt: string;
}

export interface LoyaltyRecord {
  key: string;
  unitId: string;
  unitOwnerUid?: string | null;
  clientUid?: string | null;
  clientPhone: string;
  clientName: string;
  clientEmail?: string;
  clientBirthDate?: string;
  clientInstagram?: string;
  clientPreferredStyle?: string;
  points: number;
  totalCompletedCuts: number;
  freeCutsRedeemed: number;
  updatedAt: string;
}

export interface OccupiedSlot {
  barberId: string;
  time: string;
}

export interface UnitPromotion {
  id: string;
  unitId: string;
  unitOwnerUid?: string | null;
  title: string;
  message: string;
  highlight: string;
  active: boolean;
  createdAt: string;
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  name: string;
  phone: string;
  birthDate?: string;
  instagram?: string;
  preferredStyle?: string;
  registeredUnitIds: string[];
  defaultUnitId: string;
}

export interface AuthSession {
  token: string;
  uid: string;
  email: string;
  role: UserRole;
  unitId?: string;
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  clientBirthDate?: string;
  clientInstagram?: string;
  clientPreferredStyle?: string;
  unitName?: string;
}
