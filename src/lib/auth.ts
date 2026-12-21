import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { hasPermission, type Permission } from './permissions';
import { recordAuditLog } from './audit';

export const SESSION_COOKIE_NAME = 'glai_session';

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

function getJwtSecret(): Uint8Array {
  return new TextEncoder().encode(
    process.env.AUTH_SECRET || 'growth-ledger-ai-local-dev-secret-change-in-production-32'
  );
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export interface SessionPayload {
  userId: string;
  activeShopId: string | null;
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ userId: payload.userId, activeShopId: payload.activeShopId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (typeof payload.userId !== 'string') return null;
    return {
      userId: payload.userId,
      activeShopId: typeof payload.activeShopId === 'string' ? payload.activeShopId : null,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(payload: SessionPayload) {
  const token = await createSessionToken(payload);
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: (process.env.APP_URL ?? '').startsWith('https://'),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export async function getAuthenticatedUser(tokenPayload?: SessionPayload | null) {
  const payload =
    tokenPayload === undefined
      ? await (async () => {
          const store = await cookies();
          const token = store.get(SESSION_COOKIE_NAME)?.value;
          return token ? verifySessionToken(token) : null;
        })()
      : tokenPayload;

  if (!payload) return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      mobile: true,
      memberships: {
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, shopId: true, role: true },
      },
    },
  });
  if (!user) return null;

  const activeMembership =
    (payload.activeShopId
      ? user.memberships.find((m) => m.shopId === payload.activeShopId)
      : user.memberships[0]) ?? null;

  return {
    user: { id: user.id, fullName: user.fullName, email: user.email, mobile: user.mobile },
    activeShopId: activeMembership?.shopId ?? null,
    membership: activeMembership,
  };
}

export async function requireShopContext(options?: {
  requestedShopId?: string | null;
  requiredPermission?: Permission;
  tokenPayload?: SessionPayload | null;
}) {
  const ctx = await getAuthenticatedUser(options?.tokenPayload);
  if (!ctx) throw new AuthError('Please sign in to continue.', 401);

  const targetShopId = options?.requestedShopId ?? ctx.activeShopId;
  if (!targetShopId) throw new AuthError('Create or select a shop first.', 403);

  const membership = await prisma.shopMember.findUnique({
    where: { shopId_userId: { shopId: targetShopId, userId: ctx.user.id } },
    select: { id: true, shopId: true, role: true, isActive: true },
  });

  if (!membership || !membership.isActive) {
    await recordAuditLog({
      shopId: null,
      actorUserId: ctx.user.id,
      action: 'ACCESS_DENIED_CROSS_SHOP',
      entityType: 'Shop',
      entityId: targetShopId,
      details: { reason: 'User does not belong to the requested shop.' },
    });
    throw new AuthError('Access denied: you do not have access to this shop.', 403);
  }

  if (options?.requiredPermission && !hasPermission(membership.role, options.requiredPermission)) {
    await recordAuditLog({
      shopId: membership.shopId,
      actorUserId: ctx.user.id,
      action: 'ACCESS_DENIED_PERMISSION',
      entityType: 'Permission',
      entityId: options.requiredPermission,
      details: { role: membership.role },
    });
    throw new AuthError(`Role ${membership.role} does not have permission for this action.`, 403);
  }

  return { user: ctx.user, shopId: membership.shopId, membership };
}
