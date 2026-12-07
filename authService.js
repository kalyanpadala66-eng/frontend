import { generateId, hashPassword, signJwt, verifyPassword } from '../utils/crypto.js';
import { BadRequestError, ConflictError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

export function validateEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function createAuthService(store, config) {
  async function register({ name, email, password, phone = '' }) {
    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new BadRequestError('Name is required');
    }
    if (!validateEmail(email)) {
      throw new BadRequestError('A valid email address is required');
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      throw new BadRequestError('Password must be at least 6 characters long');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await store.update((data) => {
      const existing = data.users.find((u) => u.email.toLowerCase() === normalizedEmail);
      if (existing) {
        throw new ConflictError('An account with this email already exists');
      }

      const now = new Date().toISOString();
      const memberNumber = `LIB-${String(data.users.length + 1).padStart(4, '0')}`;
      const newUser = {
        id: generateId('usr'),
        membershipNumber: memberNumber,
        name: name.trim(),
        email: normalizedEmail,
        phone: typeof phone === 'string' ? phone.trim() : '',
        role: 'member',
        active: true,
        passwordHash: hashPassword(password),
        createdAt: now,
        updatedAt: now
      };

      data.users.push(newUser);
      return newUser;
    });

    const token = signJwt(
      { sub: user.id, role: user.role, email: user.email },
      config.jwtSecret,
      config.jwtExpiresInSeconds
    );

    return {
      user: sanitizeUser(user),
      token
    };
  }

  async function login({ email, password }) {
    if (!email || !password) {
      throw new BadRequestError('Email and password are required');
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const data = await store.read();
    const user = data.users.find((u) => u.email.toLowerCase() === normalizedEmail);

    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (!user.active) {
      throw new ForbiddenError('Account is deactivated');
    }

    const token = signJwt(
      { sub: user.id, role: user.role, email: user.email },
      config.jwtSecret,
      config.jwtExpiresInSeconds
    );

    return {
      user: sanitizeUser(user),
      token
    };
  }

  return {
    register,
    login
  };
}
