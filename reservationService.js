import { generateId } from '../utils/crypto.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { paginate } from '../utils/http.js';

export function createReservationService(store) {
  async function listReservations(query = {}, requestingUser) {
    const data = await store.read();
    const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';

    const booksMap = new Map(data.books.map((b) => [b.id, b]));
    const usersMap = new Map(data.users.map((u) => [u.id, u]));

    let reservations = [...data.reservations];

    if (!isStaff) {
      reservations = reservations.filter((r) => r.userId === requestingUser.id);
    } else if (query.userId) {
      reservations = reservations.filter((r) => r.userId === query.userId);
    }

    if (query.bookId) {
      reservations = reservations.filter((r) => r.bookId === query.bookId);
    }

    if (query.status) {
      reservations = reservations.filter((r) => r.status === query.status);
    }

    reservations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const enriched = reservations.map((r) => {
      const book = booksMap.get(r.bookId);
      const user = usersMap.get(r.userId);
      return {
        ...r,
        book: book ? { id: book.id, title: book.title, author: book.author, isbn: book.isbn } : null,
        member: user
          ? { id: user.id, name: user.name, email: user.email, membershipNumber: user.membershipNumber }
          : null
      };
    });

    return paginate(enriched, query);
  }

  async function placeReservation({ bookId, userId }, requestingUser) {
    if (!bookId || typeof bookId !== 'string') {
      throw new BadRequestError('bookId is required');
    }

    const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
    const targetUserId = isStaff && userId ? userId : requestingUser.id;
    if (!isStaff && userId && userId !== requestingUser.id) {
      throw new ForbiddenError('Members can only place reservations for themselves');
    }

    return store.update((data) => {
      const book = data.books.find((b) => b.id === bookId);
      if (!book) {
        throw new NotFoundError('Book not found');
      }

      const member = data.users.find((u) => u.id === targetUserId);
      if (!member) {
        throw new NotFoundError('Member not found');
      }
      if (!member.active) {
        throw new ForbiddenError('Member account is deactivated');
      }

      if (book.availableCopies > 0) {
        throw new ConflictError('Copies are currently available; borrow the book directly instead of reserving');
      }

      const alreadyBorrowed = data.loans.some(
        (l) => l.bookId === bookId && l.userId === targetUserId && l.status === 'active'
      );
      if (alreadyBorrowed) {
        throw new ConflictError('Member currently has an active loan for this book');
      }

      const existingReservation = data.reservations.find(
        (r) =>
          r.bookId === bookId &&
          r.userId === targetUserId &&
          (r.status === 'pending' || r.status === 'ready')
      );
      if (existingReservation) {
        throw new ConflictError('Member already has an active reservation for this book');
      }

      const queuePosition =
        data.reservations.filter((r) => r.bookId === bookId && r.status === 'pending').length + 1;

      const now = new Date().toISOString();
      const newReservation = {
        id: generateId('res'),
        bookId: book.id,
        userId: member.id,
        status: 'pending',
        queuePosition,
        readyAt: null,
        expiresAt: null,
        fulfilledAt: null,
        createdAt: now,
        updatedAt: now
      };

      data.reservations.push(newReservation);
      return newReservation;
    });
  }

  async function cancelReservation(reservationId, requestingUser) {
    return store.update((data) => {
      const reservation = data.reservations.find((r) => r.id === reservationId);
      if (!reservation) {
        throw new NotFoundError('Reservation not found');
      }

      const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
      if (!isStaff && reservation.userId !== requestingUser.id) {
        throw new ForbiddenError('You can only cancel your own reservations');
      }

      if (reservation.status !== 'pending' && reservation.status !== 'ready') {
        throw new ConflictError(`Cannot cancel a reservation with status "${reservation.status}"`);
      }

      reservation.status = 'cancelled';
      reservation.updatedAt = new Date().toISOString();
      return reservation;
    });
  }

  return {
    listReservations,
    placeReservation,
    cancelReservation
  };
}
