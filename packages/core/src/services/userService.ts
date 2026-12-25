import { prisma, Prisma } from '@twiggy/database';
import { CITY_CENTERS, type Allergen, type Diet } from '@twiggy/shared';
import { AppError } from '../errors';
import { loadUserContext, serializeAddress, type AddressRecord } from './context';

export interface MeView {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'ADMIN';
  isEval: boolean;
  createdAt: string;
  profile: {
    diet: Diet;
    allergens: Allergen[];
    budget: number | null;
    city: string;
    phone: string | null;
    spicePreference: string | null;
  };
  addresses: ReturnType<typeof serializeAddress>[];
  stats: { orderCount: number; hasMemory: boolean };
}

export async function getMe(userId: string): Promise<MeView> {
  const ctx = await loadUserContext(userId);
  const [orderCount, preference] = await Promise.all([
    prisma.order.count({ where: { userId } }),
    prisma.userPreference.findUnique({ where: { userId }, select: { id: true } }),
  ]);
  return {
    id: ctx.user.id,
    email: ctx.user.email,
    name: ctx.user.name,
    role: ctx.user.role,
    isEval: ctx.user.isEval,
    createdAt: ctx.user.createdAt.toISOString(),
    profile: {
      diet: ctx.profile.diet,
      allergens: ctx.profile.allergens,
      budget: ctx.profile.budget,
      city: ctx.profile.city,
      phone: ctx.profile.phone,
      spicePreference: ctx.profile.spicePreference,
    },
    addresses: ctx.addresses.map(serializeAddress),
    stats: { orderCount, hasMemory: Boolean(preference) },
  };
}

export interface ProfilePatch {
  name?: string;
  diet?: Diet;
  allergens?: Allergen[];
  budget?: number | null;
  city?: string;
  phone?: string | null;
  spicePreference?: 'mild' | 'medium' | 'spicy' | null;
}

export async function updateProfile(userId: string, patch: ProfilePatch): Promise<MeView> {
  await loadUserContext(userId);

  if (patch.city !== undefined) {
    const known = Object.keys(CITY_CENTERS).some((c) => c.toLowerCase() === patch.city!.toLowerCase());
    if (!known) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Unsupported city "${patch.city}". Supported cities: ${Object.keys(CITY_CENTERS).join(', ')}.`,
        400,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    if (patch.name !== undefined) {
      await tx.user.update({ where: { id: userId }, data: { name: patch.name } });
    }
    const profileData: Prisma.UserProfileUpdateInput = {};
    if (patch.diet !== undefined) profileData.diet = patch.diet;
    if (patch.allergens !== undefined) profileData.allergens = JSON.stringify(patch.allergens);
    if (patch.budget !== undefined) profileData.budget = patch.budget === null ? null : new Prisma.Decimal(patch.budget);
    if (patch.city !== undefined) {
      const canonical = Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === patch.city!.toLowerCase())!;
      profileData.city = canonical;
    }
    if (patch.phone !== undefined) profileData.phone = patch.phone;
    if (patch.spicePreference !== undefined) profileData.spicePreference = patch.spicePreference;

    if (Object.keys(profileData).length > 0) {
      await tx.userProfile.upsert({
        where: { userId },
        update: profileData,
        create: { ...(profileData as Prisma.UserProfileUncheckedCreateInput), userId },
      });
    }
  });

  return getMe(userId);
}

// ──────────────────────────────────────────────────────────────
// Addresses
// ──────────────────────────────────────────────────────────────

export interface AddressInput {
  label?: string;
  line1: string;
  area: string;
  city: string;
  lat?: number;
  lng?: number;
  instructions?: string | null;
  isDefault?: boolean;
}

export async function listAddresses(userId: string) {
  const ctx = await loadUserContext(userId);
  return ctx.addresses.map(serializeAddress);
}

export async function createAddress(userId: string, input: AddressInput) {
  await loadUserContext(userId);
  const cityKey = Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === input.city.trim().toLowerCase());
  let lat = input.lat;
  let lng = input.lng;
  if (lat === undefined || lng === undefined) {
    if (!cityKey) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Unsupported city "${input.city}". Supported cities: ${Object.keys(CITY_CENTERS).join(', ')}.`,
        400,
      );
    }
    lat = CITY_CENTERS[cityKey].lat;
    lng = CITY_CENTERS[cityKey].lng;
  }
  const city = cityKey ?? input.city.trim();

  return prisma.$transaction(async (tx) => {
    const count = await tx.address.count({ where: { userId } });
    const makeDefault = input.isDefault === true || count === 0;
    if (makeDefault) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    const created = await tx.address.create({
      data: {
        userId,
        label: input.label ?? 'Home',
        line1: input.line1,
        area: input.area,
        city,
        lat,
        lng,
        instructions: input.instructions ?? null,
        isDefault: makeDefault,
      },
    });
    return serializeAddress(created);
  });
}

export async function updateAddress(userId: string, addressId: string, patch: Partial<AddressInput>) {
  const existing = await prisma.address.findFirst({ where: { id: addressId, userId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Address not found.', 404);

  const data: Prisma.AddressUpdateInput = {};
  if (patch.label !== undefined) data.label = patch.label;
  if (patch.line1 !== undefined) data.line1 = patch.line1;
  if (patch.area !== undefined) data.area = patch.area;
  if (patch.city !== undefined) data.city = patch.city;
  if (patch.lat !== undefined) data.lat = patch.lat;
  if (patch.lng !== undefined) data.lng = patch.lng;
  if (patch.instructions !== undefined) data.instructions = patch.instructions;
  if (patch.isDefault !== undefined) data.isDefault = patch.isDefault;

  return prisma.$transaction(async (tx) => {
    if (patch.isDefault === true) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    const updated = await tx.address.update({ where: { id: addressId }, data });
    return serializeAddress(updated as unknown as AddressRecord);
  });
}

export async function deleteAddress(userId: string, addressId: string) {
  const existing = await prisma.address.findFirst({ where: { id: addressId, userId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Address not found.', 404);

  await prisma.$transaction(async (tx) => {
    await tx.address.delete({ where: { id: addressId } });
    if (existing.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
  return listAddresses(userId);
}

export async function setDefaultAddress(userId: string, addressId: string) {
  const existing = await prisma.address.findFirst({ where: { id: addressId, userId } });
  if (!existing) throw new AppError('NOT_FOUND', 'Address not found.', 404);
  await prisma.$transaction(async (tx) => {
    await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    await tx.address.update({ where: { id: addressId }, data: { isDefault: true } });
  });
  return listAddresses(userId);
}

// ──────────────────────────────────────────────────────────────
// Preference memory (user-specific and deletable)
// ──────────────────────────────────────────────────────────────

export async function getMemory(userId: string) {
  await loadUserContext(userId);
  const row = await prisma.userPreference.findUnique({ where: { userId } });
  let data: Record<string, unknown> | null = null;
  if (row) {
    try {
      data = JSON.parse(row.data);
    } catch {
      data = {};
    }
  }
  return { enabled: Boolean(row), data, updatedAt: row?.updatedAt.toISOString() ?? null };
}

export async function deleteMemory(userId: string) {
  await loadUserContext(userId);
  await prisma.userPreference.deleteMany({ where: { userId } });
  return { deleted: true };
}
