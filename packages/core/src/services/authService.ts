import { randomBytes } from 'node:crypto';
import { prisma } from '@twiggy/database';
import {
  ALLERGENS,
  CITY_CENTERS,
  DIETS,
  normalizeAllergen,
  type Allergen,
  type Diet,
} from '@twiggy/shared';
import { AppError } from '../errors';
import { hashPassword, signToken, verifyPassword, type AuthUser } from '../auth';
import { loadUserContext, serializeAddress, type AddressRecord } from './context';

export interface AuthResult {
  token: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: 'CUSTOMER' | 'ADMIN';
    isEval: boolean;
  };
}

function normalizeDietInput(input: string): Diet {
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, '');
  if (key === 'nonveg' || key === 'nonvegetarian') return 'nonveg';
  if (key === 'veg' || key === 'vegetarian') return 'veg';
  if (key === 'jain') return 'jain';
  if (key === 'eggetarian' || key === 'eggitarian') return 'eggetarian';
  throw new AppError('VALIDATION_ERROR', `Unsupported diet "${input}". Supported diets: ${DIETS.join(', ')}.`, 400);
}

function normalizeAllergenListStrict(input: string[]): Allergen[] {
  const out = new Set<Allergen>();
  for (const raw of input) {
    const key = normalizeAllergen(String(raw));
    if (!key) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Unsupported allergen "${raw}". Supported allergens: ${ALLERGENS.join(', ')}.`,
        400,
      );
    }
    out.add(key);
  }
  return [...out];
}

export async function signup(input: { email: string; password: string; name: string }): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new AppError('EMAIL_TAKEN', 'An account with this email already exists.', 409);

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash,
      role: 'CUSTOMER',
      profile: {
        create: { diet: 'nonveg', allergens: '[]', city: 'Bengaluru' },
      },
    },
  });
  const token = await signToken({ id: user.id, email: user.email, role: 'CUSTOMER', isEval: false });
  return {
    token,
    user: { id: user.id, email: user.email, name: user.name, role: 'CUSTOMER', isEval: false },
  };
}

export async function login(input: { email: string; password: string }): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user) throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  const role = user.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
  const token = await signToken({ id: user.id, email: user.email, role, isEval: user.isEval });
  return {
    token,
    user: { id: user.id, email: user.email, name: user.name, role, isEval: user.isEval },
  };
}

const ADDRESS_STREETS = [
  'MG Road',
  'Indiranagar 100ft Road',
  'Koramangala 5th Block',
  'Brigade Road',
  'Residency Road',
  'Linking Road',
  'Park Street',
  'Anna Salai',
  'FC Road',
  'Banjara Hills Road No. 12',
];

/**
 * POST /api/eval/token — creates a fresh evaluation user with the given dietary profile
 * and returns a bearer token usable against all protected APIs and the MCP endpoint.
 */
export async function createEvalUser(input: {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<{ token: string; userId: string; profile: { diet: Diet; allergens: Allergen[]; city: string; budget: number | null }; address: ReturnType<typeof serializeAddress> }> {
  const diet = normalizeDietInput(input.diet);
  const allergens = normalizeAllergenListStrict(input.allergens);

  const matchedCity = Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === input.city.trim().toLowerCase());
  if (!matchedCity) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Unsupported city "${input.city}". Supported cities: ${Object.keys(CITY_CENTERS).join(', ')}.`,
      400,
    );
  }
  const center = CITY_CENTERS[matchedCity];
  const budget = input.budget !== undefined ? Number(input.budget) : null;
  if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
    throw new AppError('VALIDATION_ERROR', 'budget must be a positive number.', 400);
  }

  const suffix = `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`;
  const email = `eval-${suffix}@eval.twiggy.local`;
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  const street = ADDRESS_STREETS[Math.floor(Math.random() * ADDRESS_STREETS.length)];
  const houseNumber = 10 + Math.floor(Math.random() * 89);

  const user = await prisma.user.create({
    data: {
      email,
      name: `Eval User (${diet})`,
      passwordHash,
      role: 'CUSTOMER',
      isEval: true,
      profile: {
        create: {
          diet,
          allergens: JSON.stringify(allergens),
          city: matchedCity,
          budget: budget !== null ? budget : null,
        },
      },
      addresses: {
        create: {
          label: 'Home',
          line1: `${houseNumber} ${street}`,
          area: `${matchedCity} Central`,
          city: matchedCity,
          lat: center.lat,
          lng: center.lng,
          isDefault: true,
        },
      },
    },
    include: { addresses: true },
  });

  const authUser: AuthUser = { id: user.id, email: user.email, role: 'CUSTOMER', isEval: true };
  const token = await signToken(authUser, '24h');
  const addr = user.addresses[0] as AddressRecord;
  return {
    token,
    userId: user.id,
    profile: { diet, allergens, city: matchedCity, budget },
    address: serializeAddress({
      id: addr.id,
      label: addr.label,
      line1: addr.line1,
      area: addr.area,
      city: addr.city,
      lat: addr.lat,
      lng: addr.lng,
      instructions: addr.instructions,
      isDefault: addr.isDefault,
    }),
  };
}

/** Ensure an authenticated user id still exists in the database. */
export async function assertUserExists(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new AppError('UNAUTHORIZED', 'Account no longer exists', 401);
}

export { loadUserContext };
