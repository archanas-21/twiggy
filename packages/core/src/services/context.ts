import { prisma } from '@twiggy/database';
import { normalizeAllergens, isDiet, type Allergen, type Diet } from '@twiggy/shared';
import { AppError } from '../errors';
import type { SafetySubject } from '../safety/engine';

export interface AddressRecord {
  id: string;
  label: string;
  line1: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  instructions: string | null;
  isDefault: boolean;
}

export interface ProfileRecord {
  diet: Diet;
  allergens: Allergen[];
  budget: number | null;
  city: string;
  phone: string | null;
  spicePreference: string | null;
}

export interface UserContext {
  user: {
    id: string;
    email: string;
    name: string;
    role: 'CUSTOMER' | 'ADMIN';
    isEval: boolean;
    createdAt: Date;
  };
  profile: ProfileRecord;
  addresses: AddressRecord[];
  address: AddressRecord | null;
  subject: SafetySubject;
}

export function serializeAddress(a: AddressRecord) {
  return {
    id: a.id,
    label: a.label,
    line1: a.line1,
    area: a.area,
    city: a.city,
    lat: a.lat,
    lng: a.lng,
    instructions: a.instructions,
    isDefault: a.isDefault,
  };
}

/** Load the authenticated user with profile + addresses. Throws UNAUTHORIZED if the account is gone. */
export async function loadUserContext(userId: string): Promise<UserContext> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
    },
  });
  if (!user) throw new AppError('UNAUTHORIZED', 'Account no longer exists', 401);

  const profileRow = user.profile;
  const diet: Diet = profileRow && isDiet(profileRow.diet) ? profileRow.diet : 'nonveg';
  const allergens = normalizeAllergens(safeJsonArray(profileRow?.allergens));
  const profile: ProfileRecord = {
    diet,
    allergens,
    budget: profileRow?.budget != null ? Number(profileRow.budget) : null,
    city: profileRow?.city ?? 'Bengaluru',
    phone: profileRow?.phone ?? null,
    spicePreference: profileRow?.spicePreference ?? null,
  };

  const addresses: AddressRecord[] = user.addresses.map((a) => ({
    id: a.id,
    label: a.label,
    line1: a.line1,
    area: a.area,
    city: a.city,
    lat: a.lat,
    lng: a.lng,
    instructions: a.instructions,
    isDefault: a.isDefault,
  }));
  const address = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
      isEval: user.isEval,
      createdAt: user.createdAt,
    },
    profile,
    addresses,
    address,
    subject: { userId: user.id, diet, allergens },
  };
}

export function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
