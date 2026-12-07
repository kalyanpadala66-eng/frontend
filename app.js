import { config as defaultConfig } from './config.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { Router } from './routes/router.js';
import { createAuthService, sanitizeUser } from './services/authService.js';
import { createBookService } from './services/bookService.js';
import { createLoanService } from './services/loanService.js';
import { createMemberService } from './services/memberService.js';
import { createReportService } from './services/reportService.js';
import { createReservationService } from './services/reservationService.js';
import { JsonStore } from './storage/jsonStore.js';

export function createApp(customConfig = {}) {
  const config = { ...defaultConfig, ...customConfig };
  const store = new JsonStore(config.dataFile);

  const auth = createAuthMiddleware(store, config.jwtSecret);
  const authService = createAuthService(store, config);
  const bookService = createBookService(store);
  const memberService = createMemberService(store);
  const loanService = createLoanService(store, config);
  const reservationService = createReservationService(store);
  const reportService = createReportService(store, config);

  const router = new Router();

  // Health & API index
  router.get('/health', async ({ send }) => {
    const data = await store.read();
    send(200, {
      status: 'ok',
      service: 'library-management-system',
      timestamp: new Date().toISOString(),
      counts: {
        books: data.books.length,
        users: data.users.length,
        loans: data.loans.length,
        reservations: data.reservations.length
      }
    });
  });

  router.get('/api', async ({ send }) => {
    send(200, {
      name: 'Library Management System REST API',
      version: '1.0.0',
      endpoints: {
        auth: ['POST /api/auth/register', 'POST /api/auth/login', 'GET /api/auth/me'],
        books: [
          'GET /api/books',
          'GET /api/books/:id',
          'POST /api/books',
          'PATCH /api/books/:id',
          'DELETE /api/books/:id'
        ],
        members: [
          'GET /api/members',
          'GET /api/members/:id',
          'POST /api/members',
          'PATCH /api/members/:id'
        ],
        loans: [
          'GET /api/loans',
          'GET /api/loans/:id',
          'POST /api/loans/borrow',
          'POST /api/loans/:id/return',
          'POST /api/loans/:id/renew',
          'POST /api/loans/:id/pay-fine'
        ],
        reservations: [
          'GET /api/reservations',
          'POST /api/reservations',
          'DELETE /api/reservations/:id'
        ],
        reports: ['GET /api/reports/summary']
      }
    });
  });

  // Auth routes
  router.post('/api/auth/register', async ({ body, send }) => {
    const result = await authService.register(body);
    send(201, result);
  });

  router.post('/api/auth/login', async ({ body, send }) => {
    const result = await authService.login(body);
    send(200, result);
  });

  router.get('/api/auth/me', async ({ req, send }) => {
    const user = await auth.authenticate(req);
    send(200, { user: sanitizeUser(user) });
  });

  // Book catalog routes
  router.get('/api/books', async ({ query, send }) => {
    const result = await bookService.listBooks(query);
    send(200, result);
  });

  router.get('/api/books/:id', async ({ params, send }) => {
    const book = await bookService.getBookById(params.id);
    send(200, { book });
  });

  router.post('/api/books', async ({ req, body, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const book = await bookService.createBook(body);
    send(201, { book });
  });

  router.patch('/api/books/:id', async ({ req, params, body, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const book = await bookService.updateBook(params.id, body);
    send(200, { book });
  });

  router.put('/api/books/:id', async ({ req, params, body, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const book = await bookService.updateBook(params.id, body);
    send(200, { book });
  });

  router.delete('/api/books/:id', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const deleted = await bookService.deleteBook(params.id);
    send(200, { deleted });
  });

  // Member management routes
  router.get('/api/members', async ({ req, query, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const result = await memberService.listMembers(query);
    send(200, result);
  });

  router.get('/api/members/:id', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    if (user.id !== params.id) {
      auth.requireRole(user, ['admin', 'librarian']);
    }
    const member = await memberService.getMemberById(params.id);
    send(200, { member });
  });

  router.post('/api/members', async ({ req, body, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const member = await memberService.createUser(body, user);
    send(201, { member });
  });

  router.patch('/api/members/:id', async ({ req, params, body, send }) => {
    const user = await auth.authenticate(req);
    const member = await memberService.updateMember(params.id, body, user);
    send(200, { member });
  });

  // Loan & circulation routes
  router.get('/api/loans', async ({ req, query, send }) => {
    const user = await auth.authenticate(req);
    const result = await loanService.listLoans(query, user);
    send(200, result);
  });

  router.get('/api/loans/:id', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    const loan = await loanService.getLoanById(params.id, user);
    send(200, { loan });
  });

  router.post('/api/loans/borrow', async ({ req, body, send }) => {
    const user = await auth.authenticate(req);
    const loan = await loanService.borrowBook(body, user);
    send(201, { loan });
  });

  router.post('/api/loans/:id/return', async ({ req, params, body, send }) => {
    const user = await auth.authenticate(req);
    const result = await loanService.returnBook(params.id, user, body);
    send(200, result);
  });

  router.post('/api/loans/:id/renew', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    const loan = await loanService.renewBook(params.id, user);
    send(200, { loan });
  });

  router.post('/api/loans/:id/pay-fine', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    const loan = await loanService.payFine(params.id, user);
    send(200, { loan });
  });

  // Reservation routes
  router.get('/api/reservations', async ({ req, query, send }) => {
    const user = await auth.authenticate(req);
    const result = await reservationService.listReservations(query, user);
    send(200, result);
  });

  router.post('/api/reservations', async ({ req, body, send }) => {
    const user = await auth.authenticate(req);
    const reservation = await reservationService.placeReservation(body, user);
    send(201, { reservation });
  });

  router.delete('/api/reservations/:id', async ({ req, params, send }) => {
    const user = await auth.authenticate(req);
    const reservation = await reservationService.cancelReservation(params.id, user);
    send(200, { reservation });
  });

  // Reports route
  router.get('/api/reports/summary', async ({ req, send }) => {
    const user = await auth.authenticate(req);
    auth.requireRole(user, ['admin', 'librarian']);
    const summary = await reportService.getSummary();
    send(200, { summary });
  });

  return {
    config,
    store,
    handler: (req, res) => router.handle(req, res)
  };
}
