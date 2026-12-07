import { verifyJwt } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function createAuthMiddleware(store, jwtSecret) {
  async function authenticate(req) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyJwt(token, jwtSecret);
    if (!payload || !payload.sub) {
      throw new UnauthorizedError('Invalid or expired token');
    }

    const data = await store.read();
    const user = data.users.find((u) => u.id === payload.sub);
    if (!user) {
      throw new UnauthorizedError('User account no longer exists');
    }
    if (!user.active) {
      throw new ForbiddenError('Account is deactivated');
    }

    return user;
  }

  function requireRole(user, allowedRoles) {
    if (!allowedRoles.includes(user.role)) {
      throw new ForbiddenError(`Requires role: ${allowedRoles.join(' or ')}`);
    }
  }

  return {
    authenticate,
    requireRole
  };
}
