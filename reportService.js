import { calculateOverdueInfo } from './loanService.js';

export function createReportService(store, config) {
  async function getSummary() {
    const data = await store.read();
    const now = new Date();

    const totalBooks = data.books.length;
    const totalCopies = data.books.reduce((sum, b) => sum + b.totalCopies, 0);
    const availableCopies = data.books.reduce((sum, b) => sum + b.availableCopies, 0);

    const activeLoans = data.loans.filter((l) => l.status === 'active');
    const returnedLoans = data.loans.filter((l) => l.status === 'returned');

    let overdueLoansCount = 0;
    let accruedActiveFines = 0;
    for (const loan of activeLoans) {
      const info = calculateOverdueInfo(loan.dueDate, now, config.dailyFineRate);
      if (info.isOverdue) {
        overdueLoansCount += 1;
        accruedActiveFines += info.accruedFine;
      }
    }

    const unpaidReturnedFines = returnedLoans
      .filter((l) => l.fineAmount > 0 && !l.finePaid)
      .reduce((sum, l) => sum + l.fineAmount, 0);

    const collectedFines = returnedLoans
      .filter((l) => l.fineAmount > 0 && l.finePaid)
      .reduce((sum, l) => sum + l.fineAmount, 0);

    // Borrow count per book
    const borrowCounts = new Map();
    for (const loan of data.loans) {
      borrowCounts.set(loan.bookId, (borrowCounts.get(loan.bookId) || 0) + 1);
    }

    const booksById = new Map(data.books.map((b) => [b.id, b]));
    const topBorrowedBooks = [...borrowCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([bookId, count]) => {
        const book = booksById.get(bookId);
        return {
          bookId,
          title: book ? book.title : 'Deleted Book',
          author: book ? book.author : null,
          borrowCount: count
        };
      });

    const categories = {};
    for (const book of data.books) {
      const cat = book.category || 'General';
      categories[cat] = (categories[cat] || 0) + 1;
    }

    return {
      catalog: {
        totalBooks,
        totalCopies,
        availableCopies,
        borrowedCopies: totalCopies - availableCopies,
        categories
      },
      circulation: {
        totalLoans: data.loans.length,
        activeLoans: activeLoans.length,
        returnedLoans: returnedLoans.length,
        overdueLoans: overdueLoansCount,
        pendingReservations: data.reservations.filter((r) => r.status === 'pending').length,
        readyReservations: data.reservations.filter((r) => r.status === 'ready').length
      },
      fines: {
        dailyRate: config.dailyFineRate,
        unpaidReturnedFines: Number(unpaidReturnedFines.toFixed(2)),
        accruedActiveFines: Number(accruedActiveFines.toFixed(2)),
        collectedFines: Number(collectedFines.toFixed(2))
      },
      members: {
        totalUsers: data.users.length,
        activeMembers: data.users.filter((u) => u.role === 'member' && u.active).length,
        staffCount: data.users.filter((u) => u.role === 'admin' || u.role === 'librarian').length
      },
      topBorrowedBooks
    };
  }

  return {
    getSummary
  };
}
