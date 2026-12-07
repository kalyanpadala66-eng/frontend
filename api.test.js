import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { seedStore } from '../src/seed.js';

let server;
let baseUrl;
let tempDir;
let store;

async function request(method, urlPath, { body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data };
}

async function loginAs(email, password) {
  const res = await request('POST', '/api/auth/login', {
    body: { email, password }
  });
  assert.equal(res.status, 200);
  return res.data;
}

describe('Library Management System REST API', () => {
  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lms-test-'));
    const dataFile = path.join(tempDir, 'library.json');
    const app = createApp({
      dataFile,
      jwtSecret: 'test-secret-key',
      loanPeriodDays: 14,
      maxActiveLoansPerMember: 5,
      dailyFineRate: 1.5,
      maxRenewals: 2
    });
    store = app.store;
    server = http.createServer(app.handler);

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await seedStore(store);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('returns health status and API index', async () => {
    const health = await request('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    assert.equal(health.data.counts.books, 6);

    const index = await request('GET', '/api');
    assert.equal(index.status, 200);
    assert.ok(index.data.endpoints.books.length > 0);
  });

  it('registers a new member, logs in, and returns profile on /api/auth/me', async () => {
    const reg = await request('POST', '/api/auth/register', {
      body: {
        name: 'Charlie Member',
        email: 'charlie@example.com',
        password: 'password123',
        phone: '555-9999'
      }
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'member');
    assert.equal(reg.data.user.passwordHash, undefined);
    assert.ok(reg.data.token);

    const me = await request('GET', '/api/auth/me', { token: reg.data.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'charlie@example.com');

    const duplicate = await request('POST', '/api/auth/register', {
      body: {
        name: 'Charlie Duplicate',
        email: 'charlie@example.com',
        password: 'password123'
      }
    });
    assert.equal(duplicate.status, 409);
  });

  it('enforces role-based access control for book management', async () => {
    const memberAuth = await loginAs('alice@example.com', 'member123');
    const librarianAuth = await loginAs('librarian@library.local', 'librarian123');

    const forbiddenCreate = await request('POST', '/api/books', {
      token: memberAuth.token,
      body: {
        title: 'Unauthorized Book',
        author: 'Nobody',
        isbn: '9780000000001',
        totalCopies: 1
      }
    });
    assert.equal(forbiddenCreate.status, 403);

    const created = await request('POST', '/api/books', {
      token: librarianAuth.token,
      body: {
        title: 'Refactoring',
        author: 'Martin Fowler',
        isbn: '978-0134757599',
        category: 'Software Engineering',
        publishedYear: 2018,
        totalCopies: 2,
        shelfLocation: 'CS-C1'
      }
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.book.isbn, '9780134757599');
    assert.equal(created.data.book.availableCopies, 2);

    const search = await request('GET', '/api/books?q=Refactoring');
    assert.equal(search.status, 200);
    assert.equal(search.data.data.length, 1);

    const updated = await request('PATCH', `/api/books/${created.data.book.id}`, {
      token: librarianAuth.token,
      body: { totalCopies: 4 }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.book.totalCopies, 4);
    assert.equal(updated.data.book.availableCopies, 4);

    const deleted = await request('DELETE', `/api/books/${created.data.book.id}`, {
      token: librarianAuth.token
    });
    assert.equal(deleted.status, 200);
  });

  it('handles borrow, renew, overdue return, fine calculation, and fine payment', async () => {
    const memberAuth = await loginAs('alice@example.com', 'member123');
    const booksRes = await request('GET', '/api/books?q=Atomic%20Habits');
    const book = booksRes.data.data[0];
    assert.equal(book.availableCopies, 4);

    // Borrow
    const borrowRes = await request('POST', '/api/loans/borrow', {
      token: memberAuth.token,
      body: { bookId: book.id }
    });
    assert.equal(borrowRes.status, 201);
    const loan = borrowRes.data.loan;
    assert.equal(loan.status, 'active');

    // Verify available copies decremented
    const bookAfterBorrow = await request('GET', `/api/books/${book.id}`);
    assert.equal(bookAfterBorrow.data.book.availableCopies, 3);

    // Prevent borrowing duplicate copy of same book
    const dupBorrow = await request('POST', '/api/loans/borrow', {
      token: memberAuth.token,
      body: { bookId: book.id }
    });
    assert.equal(dupBorrow.status, 409);

    // Renew loan
    const renewRes = await request('POST', `/api/loans/${loan.id}/renew`, {
      token: memberAuth.token
    });
    assert.equal(renewRes.status, 200);
    assert.equal(renewRes.data.loan.renewalCount, 1);

    // Return 3 days after renewed dueDate -> triggers overdue fine (3 * 1.5 = 4.5)
    const lateReturnDate = new Date(
      new Date(renewRes.data.loan.dueDate).getTime() + 3 * 86400000
    ).toISOString();

    const returnRes = await request('POST', `/api/loans/${loan.id}/return`, {
      token: memberAuth.token,
      body: { returnDate: lateReturnDate }
    });
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.data.loan.status, 'returned');
    assert.equal(returnRes.data.loan.overdueDays, 3);
    assert.equal(returnRes.data.loan.fineAmount, 4.5);
    assert.equal(returnRes.data.loan.finePaid, false);

    // Pay fine
    const payRes = await request('POST', `/api/loans/${loan.id}/pay-fine`, {
      token: memberAuth.token
    });
    assert.equal(payRes.status, 200);
    assert.equal(payRes.data.loan.finePaid, true);
  });

  it('promotes pending reservation to ready when unavailable book is returned and blocks queue jumping', async () => {
    const bobAuth = await loginAs('bob@example.com', 'member123');
    const aliceAuth = await loginAs('alice@example.com', 'member123');
    const librarianAuth = await loginAs('librarian@library.local', 'librarian123');

    // Seed has Dune with 0 availableCopies, loaned to Bob, and Alice has a pending reservation
    const duneRes = await request('GET', '/api/books?q=Dune');
    const dune = duneRes.data.data[0];
    assert.equal(dune.availableCopies, 0);

    const bobLoansRes = await request('GET', `/api/loans?bookId=${dune.id}&status=active`, {
      token: bobAuth.token
    });
    const bobLoan = bobLoansRes.data.data[0];

    // Bob returns Dune -> Alice's reservation should become 'ready'
    const returnRes = await request('POST', `/api/loans/${bobLoan.id}/return`, {
      token: bobAuth.token
    });
    assert.equal(returnRes.status, 200);
    assert.ok(returnRes.data.promotedReservation);
    assert.equal(returnRes.data.promotedReservation.status, 'ready');
    assert.equal(returnRes.data.promotedReservation.userId, aliceAuth.user.id);

    // Another user (Charlie) tries to borrow Dune while Alice's reservation is ready -> blocked
    const charlie = await request('POST', '/api/auth/register', {
      body: { name: 'Charlie', email: 'charlie2@example.com', password: 'password123' }
    });
    const jumpAttempt = await request('POST', '/api/loans/borrow', {
      token: charlie.data.token,
      body: { bookId: dune.id }
    });
    assert.equal(jumpAttempt.status, 409);

    // Alice borrows Dune -> fulfills her ready reservation
    const aliceBorrow = await request('POST', '/api/loans/borrow', {
      token: aliceAuth.token,
      body: { bookId: dune.id }
    });
    assert.equal(aliceBorrow.status, 201);

    const aliceReservations = await request('GET', `/api/reservations?bookId=${dune.id}`, {
      token: librarianAuth.token
    });
    assert.equal(aliceReservations.data.data[0].status, 'fulfilled');
  });

  it('provides summary reports to staff and blocks members', async () => {
    const memberAuth = await loginAs('alice@example.com', 'member123');
    const adminAuth = await loginAs('admin@library.local', 'admin123');

    const denied = await request('GET', '/api/reports/summary', { token: memberAuth.token });
    assert.equal(denied.status, 403);

    const report = await request('GET', '/api/reports/summary', { token: adminAuth.token });
    assert.equal(report.status, 200);
    assert.equal(report.data.summary.catalog.totalBooks, 6);
    assert.equal(report.data.summary.circulation.overdueLoans, 1);
    assert.ok(report.data.summary.topBorrowedBooks.length > 0);
  });
});
