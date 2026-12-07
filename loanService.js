import { generateId } from '../utils/crypto.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { paginate } from '../utils/http.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function calculateOverdueInfo(dueDateIso, referenceDate = new Date(), dailyFineRate = 1.0) {
  const dueMs = new Date(dueDateIso).getTime();
  const refMs = referenceDate instanceof Date ? referenceDate.getTime() : new Date(referenceDate).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(refMs) || refMs <= dueMs) {
    return { isOverdue: false, overdueDays: 0, accruedFine: 0 };
  }
  const overdueDays = Math.ceil((refMs - dueMs) / MS_PER_DAY);
  const accruedFine = Number((overdueDays * dailyFineRate).toFixed(2));
  return { isOverdue: true, overdueDays, accruedFine };
}

function enrichLoan(loan, booksMap, usersMap, dailyFineRate) {
  const book = booksMap.get(loan.bookId);
  const user = usersMap.get(loan.userId);
  const overdueInfo =
    loan.status === 'active'
      ? calculateOverdueInfo(loan.dueDate, new Date(), dailyFineRate)
      : {
          isOverdue: loan.overdueDays > 0,
          overdueDays: loan.overdueDays || 0,
          accruedFine: loan.fineAmount || 0
        };

  return {
    ...loan,
    ...overdueInfo,
    book: book
      ? { id: book.id, title: book.title, author: book.author, isbn: book.isbn }
      : null,
    member: user
      ? { id: user.id, name: user.name, email: user.email, membershipNumber: user.membershipNumber }
      : null
  };
}

export function createLoanService(store, config) {
  async function listLoans(query = {}, requestingUser) {
    const data = await store.read();
    const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';

    const booksMap = new Map(data.books.map((b) => [b.id, b]));
    const usersMap = new Map(data.users.map((u) => [u.id, u]));

    let loans = data.loans.map((l) => enrichLoan(l, booksMap, usersMap, config.dailyFineRate));

    if (!isStaff) {
      loans = loans.filter((l) => l.userId === requestingUser.id);
    } else if (query.userId) {
      loans = loans.filter((l) => l.userId === query.userId);
    }

    if (query.bookId) {
      loans = loans.filter((l) => l.bookId === query.bookId);
    }

    if (query.status === 'overdue') {
      loans = loans.filter((l) => l.status === 'active' && l.isOverdue);
    } else if (query.status === 'active' || query.status === 'returned') {
      loans = loans.filter((l) => l.status === query.status);
    }

    loans.sort((a, b) => b.borrowedAt.localeCompare(a.borrowedAt));
    return paginate(loans, query);
  }

  async function getLoanById(loanId, requestingUser) {
    const data = await store.read();
    const loan = data.loans.find((l) => l.id === loanId);
    if (!loan) {
      throw new NotFoundError('Loan record not found');
    }

    const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
    if (!isStaff && loan.userId !== requestingUser.id) {
      throw new ForbiddenError('You can only view your own loans');
    }

    const booksMap = new Map(data.books.map((b) => [b.id, b]));
    const usersMap = new Map(data.users.map((u) => [u.id, u]));
    return enrichLoan(loan, booksMap, usersMap, config.dailyFineRate);
  }

  async function borrowBook({ bookId, userId, dueDays }, requestingUser) {
    if (!bookId || typeof bookId !== 'string') {
      throw new BadRequestError('bookId is required');
    }

    const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
    const targetUserId = isStaff && userId ? userId : requestingUser.id;
    if (!isStaff && userId && userId !== requestingUser.id) {
      throw new ForbiddenError('Members can only borrow books for themselves');
    }

    const effectiveLoanDays = dueDays !== undefined ? Number(dueDays) : config.loanPeriodDays;
    if (!Number.isInteger(effectiveLoanDays) || effectiveLoanDays < 1 || effectiveLoanDays > 90) {
      throw new BadRequestError('dueDays must be an integer between 1 and 90');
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

      const memberActiveLoans = data.loans.filter(
        (l) => l.userId === targetUserId && l.status === 'active'
      );
      if (memberActiveLoans.length >= config.maxActiveLoansPerMember) {
        throw new ConflictError(
          `Member has reached the maximum active loan limit (${config.maxActiveLoansPerMember})`
        );
      }

      const alreadyBorrowed = memberActiveLoans.some((l) => l.bookId === bookId);
      if (alreadyBorrowed) {
        throw new ConflictError('Member already has an active loan for this book');
      }

      if (book.availableCopies < 1) {
        throw new ConflictError('No copies currently available for this book');
      }

      // Check ready reservations queue
      const readyReservations = data.reservations.filter(
        (r) => r.bookId === bookId && r.status === 'ready'
      );
      const userReadyReservation = readyReservations.find((r) => r.userId === targetUserId);
      if (!userReadyReservation && book.availableCopies <= readyReservations.length) {
        throw new ConflictError('Available copies are currently held for existing reservations');
      }

      const now = new Date();
      const dueDate = new Date(now.getTime() + effectiveLoanDays * MS_PER_DAY);

      book.availableCopies -= 1;
      book.updatedAt = now.toISOString();

      if (userReadyReservation) {
        userReadyReservation.status = 'fulfilled';
        userReadyReservation.fulfilledAt = now.toISOString();
        userReadyReservation.updatedAt = now.toISOString();
      }

      const newLoan = {
        id: generateId('ln'),
        bookId: book.id,
        userId: member.id,
        issuedBy: requestingUser.id,
        status: 'active',
        borrowedAt: now.toISOString(),
        dueDate: dueDate.toISOString(),
        returnedAt: null,
        renewalCount: 0,
        overdueDays: 0,
        fineAmount: 0,
        finePaid: true,
        finePaidAt: null
      };

      data.loans.push(newLoan);
      const booksMap = new Map([[book.id, book]]);
      const usersMap = new Map([[member.id, member]]);
      return enrichLoan(newLoan, booksMap, usersMap, config.dailyFineRate);
    });
  }

  async function returnBook(loanId, requestingUser, { returnDate } = {}) {
    return store.update((data) => {
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan) {
        throw new NotFoundError('Loan record not found');
      }

      const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
      if (!isStaff && loan.userId !== requestingUser.id) {
        throw new ForbiddenError('You can only return your own loans');
      }

      if (loan.status === 'returned') {
        throw new ConflictError('This loan has already been returned');
      }

      const book = data.books.find((b) => b.id === loan.bookId);
      const effectiveReturnDate = returnDate ? new Date(returnDate) : new Date();
      if (Number.isNaN(effectiveReturnDate.getTime())) {
        throw new BadRequestError('Invalid returnDate');
      }

      const { overdueDays, accruedFine } = calculateOverdueInfo(
        loan.dueDate,
        effectiveReturnDate,
        config.dailyFineRate
      );

      loan.status = 'returned';
      loan.returnedAt = effectiveReturnDate.toISOString();
      loan.overdueDays = overdueDays;
      loan.fineAmount = accruedFine;
      loan.finePaid = accruedFine === 0;
      loan.finePaidAt = null;

      let promotedReservation = null;
      if (book) {
        book.availableCopies = Math.min(book.totalCopies, book.availableCopies + 1);
        book.updatedAt = effectiveReturnDate.toISOString();

        // Promote oldest pending reservation for this book to ready
        const nextPending = data.reservations
          .filter((r) => r.bookId === book.id && r.status === 'pending')
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];

        if (nextPending) {
          nextPending.status = 'ready';
          nextPending.readyAt = effectiveReturnDate.toISOString();
          nextPending.expiresAt = new Date(
            effectiveReturnDate.getTime() + 3 * MS_PER_DAY
          ).toISOString();
          nextPending.updatedAt = effectiveReturnDate.toISOString();
          promotedReservation = nextPending;
        }
      }

      const booksMap = new Map(book ? [[book.id, book]] : []);
      const user = data.users.find((u) => u.id === loan.userId);
      const usersMap = new Map(user ? [[user.id, user]] : []);

      return {
        loan: enrichLoan(loan, booksMap, usersMap, config.dailyFineRate),
        promotedReservation
      };
    });
  }

  async function renewBook(loanId, requestingUser) {
    return store.update((data) => {
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan) {
        throw new NotFoundError('Loan record not found');
      }

      const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
      if (!isStaff && loan.userId !== requestingUser.id) {
        throw new ForbiddenError('You can only renew your own loans');
      }

      if (loan.status !== 'active') {
        throw new ConflictError('Only active loans can be renewed');
      }

      const now = new Date();
      const { isOverdue } = calculateOverdueInfo(loan.dueDate, now, config.dailyFineRate);
      if (isOverdue) {
        throw new ConflictError('Overdue loans cannot be renewed; please return the book first');
      }

      if (loan.renewalCount >= config.maxRenewals) {
        throw new ConflictError(`Maximum renewal limit (${config.maxRenewals}) reached`);
      }

      const hasPendingHold = data.reservations.some(
        (r) => r.bookId === loan.bookId && r.status === 'pending'
      );
      if (hasPendingHold) {
        throw new ConflictError('Cannot renew: another member has a pending reservation for this book');
      }

      const currentDueMs = new Date(loan.dueDate).getTime();
      loan.dueDate = new Date(currentDueMs + config.loanPeriodDays * MS_PER_DAY).toISOString();
      loan.renewalCount += 1;

      const book = data.books.find((b) => b.id === loan.bookId);
      const user = data.users.find((u) => u.id === loan.userId);
      const booksMap = new Map(book ? [[book.id, book]] : []);
      const usersMap = new Map(user ? [[user.id, user]] : []);

      return enrichLoan(loan, booksMap, usersMap, config.dailyFineRate);
    });
  }

  async function payFine(loanId, requestingUser) {
    return store.update((data) => {
      const loan = data.loans.find((l) => l.id === loanId);
      if (!loan) {
        throw new NotFoundError('Loan record not found');
      }

      const isStaff = requestingUser.role === 'admin' || requestingUser.role === 'librarian';
      if (!isStaff && loan.userId !== requestingUser.id) {
        throw new ForbiddenError('You can only pay fines on your own loans');
      }

      if (loan.fineAmount <= 0) {
        throw new BadRequestError('This loan has no fine');
      }
      if (loan.finePaid) {
        throw new ConflictError('Fine has already been paid');
      }

      loan.finePaid = true;
      loan.finePaidAt = new Date().toISOString();

      const book = data.books.find((b) => b.id === loan.bookId);
      const user = data.users.find((u) => u.id === loan.userId);
      const booksMap = new Map(book ? [[book.id, book]] : []);
      const usersMap = new Map(user ? [[user.id, user]] : []);

      return enrichLoan(loan, booksMap, usersMap, config.dailyFineRate);
    });
  }

  return {
    listLoans,
    getLoanById,
    borrowBook,
    returnBook,
    renewBook,
    payFine
  };
}
