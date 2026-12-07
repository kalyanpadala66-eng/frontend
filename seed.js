import { config } from './config.js';
import { JsonStore } from './storage/jsonStore.js';
import { generateId, hashPassword } from './utils/crypto.js';

export async function seedStore(store) {
  const now = new Date();
  const daysAgo = (days) => new Date(now.getTime() - days * 86400000).toISOString();
  const daysFromNow = (days) => new Date(now.getTime() + days * 86400000).toISOString();

  const adminId = generateId('usr');
  const librarianId = generateId('usr');
  const aliceId = generateId('usr');
  const bobId = generateId('usr');

  const users = [
    {
      id: adminId,
      membershipNumber: 'LIB-0001',
      name: 'System Admin',
      email: 'admin@library.local',
      phone: '555-0100',
      role: 'admin',
      active: true,
      passwordHash: hashPassword('admin123'),
      createdAt: daysAgo(60),
      updatedAt: daysAgo(60)
    },
    {
      id: librarianId,
      membershipNumber: 'LIB-0002',
      name: 'Clara Oswald',
      email: 'librarian@library.local',
      phone: '555-0101',
      role: 'librarian',
      active: true,
      passwordHash: hashPassword('librarian123'),
      createdAt: daysAgo(45),
      updatedAt: daysAgo(45)
    },
    {
      id: aliceId,
      membershipNumber: 'LIB-0003',
      name: 'Alice Johnson',
      email: 'alice@example.com',
      phone: '555-0102',
      role: 'member',
      active: true,
      passwordHash: hashPassword('member123'),
      createdAt: daysAgo(30),
      updatedAt: daysAgo(30)
    },
    {
      id: bobId,
      membershipNumber: 'LIB-0004',
      name: 'Bob Smith',
      email: 'bob@example.com',
      phone: '555-0103',
      role: 'member',
      active: true,
      passwordHash: hashPassword('member123'),
      createdAt: daysAgo(20),
      updatedAt: daysAgo(20)
    }
  ];

  const bookCleanCodeId = generateId('bk');
  const bookDuneId = generateId('bk');
  const bookPragProgId = generateId('bk');

  const books = [
    {
      id: bookCleanCodeId,
      title: 'Clean Code',
      author: 'Robert C. Martin',
      isbn: '9780132350884',
      category: 'Software Engineering',
      publishedYear: 2008,
      totalCopies: 3,
      availableCopies: 2,
      shelfLocation: 'CS-A1',
      description: 'A handbook of agile software craftsmanship.',
      createdAt: daysAgo(40),
      updatedAt: daysAgo(2)
    },
    {
      id: bookPragProgId,
      title: 'The Pragmatic Programmer',
      author: 'Andrew Hunt, David Thomas',
      isbn: '9780135957059',
      category: 'Software Engineering',
      publishedYear: 2019,
      totalCopies: 2,
      availableCopies: 2,
      shelfLocation: 'CS-A2',
      description: 'Your journey to mastery, 20th anniversary edition.',
      createdAt: daysAgo(40),
      updatedAt: daysAgo(40)
    },
    {
      id: generateId('bk'),
      title: 'Designing Data-Intensive Applications',
      author: 'Martin Kleppmann',
      isbn: '9781449373320',
      category: 'Distributed Systems',
      publishedYear: 2017,
      totalCopies: 2,
      availableCopies: 2,
      shelfLocation: 'CS-B4',
      description: 'The big ideas behind reliable, scalable, and maintainable systems.',
      createdAt: daysAgo(35),
      updatedAt: daysAgo(35)
    },
    {
      id: bookDuneId,
      title: 'Dune',
      author: 'Frank Herbert',
      isbn: '9780441172719',
      category: 'Science Fiction',
      publishedYear: 1965,
      totalCopies: 1,
      availableCopies: 0,
      shelfLocation: 'FIC-S1',
      description: 'Epic science fiction novel set on the desert planet Arrakis.',
      createdAt: daysAgo(30),
      updatedAt: daysAgo(18)
    },
    {
      id: generateId('bk'),
      title: 'Atomic Habits',
      author: 'James Clear',
      isbn: '9780735211292',
      category: 'Self-Help',
      publishedYear: 2018,
      totalCopies: 4,
      availableCopies: 4,
      shelfLocation: 'SH-C2',
      description: 'An easy & proven way to build good habits & break bad ones.',
      createdAt: daysAgo(25),
      updatedAt: daysAgo(25)
    },
    {
      id: generateId('bk'),
      title: '1984',
      author: 'George Orwell',
      isbn: '9780451524935',
      category: 'Classic Fiction',
      publishedYear: 1949,
      totalCopies: 3,
      availableCopies: 3,
      shelfLocation: 'FIC-C3',
      description: 'Dystopian social science fiction novel and cautionary tale.',
      createdAt: daysAgo(25),
      updatedAt: daysAgo(25)
    }
  ];

  const loans = [
    {
      id: generateId('ln'),
      bookId: bookCleanCodeId,
      userId: aliceId,
      issuedBy: librarianId,
      status: 'active',
      borrowedAt: daysAgo(2),
      dueDate: daysFromNow(12),
      returnedAt: null,
      renewalCount: 0,
      overdueDays: 0,
      fineAmount: 0,
      finePaid: true,
      finePaidAt: null
    },
    {
      id: generateId('ln'),
      bookId: bookDuneId,
      userId: bobId,
      issuedBy: librarianId,
      status: 'active',
      borrowedAt: daysAgo(18),
      dueDate: daysAgo(4), // Intentionally overdue by 4 days for demo/testing
      returnedAt: null,
      renewalCount: 0,
      overdueDays: 0,
      fineAmount: 0,
      finePaid: true,
      finePaidAt: null
    },
    {
      id: generateId('ln'),
      bookId: bookPragProgId,
      userId: aliceId,
      issuedBy: librarianId,
      status: 'returned',
      borrowedAt: daysAgo(25),
      dueDate: daysAgo(11),
      returnedAt: daysAgo(13),
      renewalCount: 0,
      overdueDays: 0,
      fineAmount: 0,
      finePaid: true,
      finePaidAt: null
    }
  ];

  const reservations = [
    {
      id: generateId('res'),
      bookId: bookDuneId,
      userId: aliceId,
      status: 'pending',
      queuePosition: 1,
      readyAt: null,
      expiresAt: null,
      fulfilledAt: null,
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1)
    }
  ];

  await store.reset({ books, users, loans, reservations });
  return { books, users, loans, reservations };
}

// Run directly via `node src/seed.js`
const isDirectRun = process.argv[1] && process.argv[1].endsWith('seed.js');
if (isDirectRun) {
  const store = new JsonStore(config.dataFile);
  const seeded = await seedStore(store);
  console.log(
    `Seeded ${seeded.books.length} books, ${seeded.users.length} users, ${seeded.loans.length} loans, ${seeded.reservations.length} reservations into ${config.dataFile}`
  );
  console.log('Demo accounts:');
  console.log('  Admin:     admin@library.local / admin123');
  console.log('  Librarian: librarian@library.local / librarian123');
  console.log('  Member:    alice@example.com / member123');
  console.log('  Member:    bob@example.com / member123');
}
