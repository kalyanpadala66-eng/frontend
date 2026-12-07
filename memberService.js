import { generateId, hashPassword } from '../utils/crypto.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { paginate } from '../utils/http.js';
import { sanitizeUser, validateEmail } from './authService.js';

const VALID_ROLES = ['member', 'librarian', 'admin'];

export function createMemberService(store) {
  async function listMembers(query = {}) {
    const data = await store.read();
    let users = data.users.map(sanitizeUser);

    if (query.q) {
      const term = String(query.q).trim().toLowerCase();
      users = users.filter(
        (u) =>
          u.name.toLowerCase().includes(term) ||
          u.email.toLowerCase().includes(term) ||
          (u.membershipNumber && u.membershipNumber.toLowerCase().includes(term))
      );
    }

    if (query.role) {
      users = users.filter((u) => u.role === query.role);
    }

    if (query.active !== undefined) {
      const activeBool = query.active === 'true';
      users = users.filter((u) => u.active === activeBool);
    }

    users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return paginate(users, query);
  }

  async function getMemberById(userId) {
    const data = await store.read();
    const user = data.users.find((u) => u.id === userId);
    if (!user) {
      throw new NotFoundError('Member not found');
    }

    const userLoans = data.loans.filter((l) => l.userId === userId);
    const activeLoansCount = userLoans.filter((l) => l.status === 'active').length;
    const unpaidFinesTotal = userLoans
      .filter((l) => l.status === 'returned' && l.fineAmount > 0 && !l.finePaid)
      .reduce((sum, l) => sum + l.fineAmount, 0);

    return {
      ...sanitizeUser(user),
      stats: {
        activeLoansCount,
        totalLoansCount: userLoans.length,
        unpaidFinesTotal: Number(unpaidFinesTotal.toFixed(2))
      }
    };
  }

  async function createUser(input, requestingUser) {
    const { name, email, password, phone = '', role = 'member' } = input;

    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new BadRequestError('Name is required');
    }
    if (!validateEmail(email)) {
      throw new BadRequestError('A valid email address is required');
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      throw new BadRequestError('Password must be at least 6 characters long');
    }
    if (!VALID_ROLES.includes(role)) {
      throw new BadRequestError(`Invalid role. Must be one of: ${VALID_ROLES.join(', ')}`);
    }
    if (role === 'admin' && requestingUser.role !== 'admin') {
      throw new ForbiddenError('Only admins can create another admin user');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const created = await store.update((data) => {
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
        role,
        active: true,
        passwordHash: hashPassword(password),
        createdAt: now,
        updatedAt: now
      };

      data.users.push(newUser);
      return newUser;
    });

    return sanitizeUser(created);
  }

  async function updateMember(userId, input, requestingUser) {
    return store.update((data) => {
      const user = data.users.find((u) => u.id === userId);
      if (!user) {
        throw new NotFoundError('Member not found');
      }

      const isSelf = requestingUser.id === userId;
      const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
      if (!isSelf && !isStaff) {
        throw new ForbiddenError('You can only update your own profile');
      }

      if (input.name !== undefined) {
        if (typeof input.name !== 'string' || !input.name.trim()) {
          throw new BadRequestError('Name cannot be empty');
        }
        user.name = input.name.trim();
      }

      if (input.phone !== undefined) {
        user.phone = typeof input.phone === 'string' ? input.phone.trim() : '';
      }

      if (input.active !== undefined) {
        if (!isStaff) {
          throw new ForbiddenError('Only staff can change account active status');
        }
        if (typeof input.active !== 'boolean') {
          throw new BadRequestError('active must be a boolean');
        }
        user.active = input.active;
      }

      if (input.role !== undefined) {
        if (requestingUser.role !== 'admin') {
          throw new ForbiddenError('Only admins can change user roles');
        }
        if (!VALID_ROLES.includes(input.role)) {
          throw new BadRequestError(`Invalid role. Must be one of: ${VALID_ROLES.join(', ')}`);
        }
        user.role = input.role;
      }

      user.updatedAt = new Date().toISOString();
      return sanitizeUser(user);
    });
  }

  return {
    listMembers,
    getMemberById,
    createUser,
    updateMember
  };
}
