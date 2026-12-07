import { generateId } from '../utils/crypto.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { paginate } from '../utils/http.js';

function normalizeIsbn(isbn) {
  return String(isbn).replace(/[\s-]+/g, '').trim().toUpperCase();
}

export function createBookService(store) {
  async function listBooks(query = {}) {
    const data = await store.read();
    let books = [...data.books];

    if (query.q) {
      const term = String(query.q).trim().toLowerCase();
      books = books.filter(
        (b) =>
          b.title.toLowerCase().includes(term) ||
          b.author.toLowerCase().includes(term) ||
          b.isbn.toLowerCase().includes(term) ||
          (b.category && b.category.toLowerCase().includes(term))
      );
    }

    if (query.category) {
      const category = String(query.category).trim().toLowerCase();
      books = books.filter((b) => b.category && b.category.toLowerCase() === category);
    }

    if (query.availableOnly === 'true') {
      books = books.filter((b) => b.availableCopies > 0);
    }

    const sortBy = ['title', 'author', 'publishedYear', 'createdAt'].includes(query.sortBy)
      ? query.sortBy
      : 'createdAt';
    const order = query.order === 'asc' ? 1 : -1;

    books.sort((a, b) => {
      const valA = a[sortBy] ?? '';
      const valB = b[sortBy] ?? '';
      if (typeof valA === 'number' && typeof valB === 'number') {
        return (valA - valB) * order;
      }
      return String(valA).localeCompare(String(valB)) * order;
    });

    return paginate(books, query);
  }

  async function getBookById(bookId) {
    const data = await store.read();
    const book = data.books.find((b) => b.id === bookId);
    if (!book) {
      throw new NotFoundError('Book not found');
    }
    return book;
  }

  async function createBook(input) {
    const {
      title,
      author,
      isbn,
      category = 'General',
      publishedYear = null,
      totalCopies = 1,
      shelfLocation = '',
      description = ''
    } = input;

    if (!title || typeof title !== 'string' || !title.trim()) {
      throw new BadRequestError('Book title is required');
    }
    if (!author || typeof author !== 'string' || !author.trim()) {
      throw new BadRequestError('Book author is required');
    }
    if (!isbn || typeof isbn !== 'string' || !isbn.trim()) {
      throw new BadRequestError('Book ISBN is required');
    }

    const parsedCopies = Number(totalCopies);
    if (!Number.isInteger(parsedCopies) || parsedCopies < 1) {
      throw new BadRequestError('totalCopies must be an integer >= 1');
    }

    let parsedYear = null;
    if (publishedYear !== null && publishedYear !== undefined && publishedYear !== '') {
      parsedYear = Number(publishedYear);
      if (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > new Date().getFullYear() + 1) {
        throw new BadRequestError('publishedYear must be a valid 4-digit year');
      }
    }

    const cleanIsbn = normalizeIsbn(isbn);

    return store.update((data) => {
      const duplicate = data.books.find((b) => normalizeIsbn(b.isbn) === cleanIsbn);
      if (duplicate) {
        throw new ConflictError(`A book with ISBN ${cleanIsbn} already exists`);
      }

      const now = new Date().toISOString();
      const newBook = {
        id: generateId('bk'),
        title: title.trim(),
        author: author.trim(),
        isbn: cleanIsbn,
        category: typeof category === 'string' && category.trim() ? category.trim() : 'General',
        publishedYear: parsedYear,
        totalCopies: parsedCopies,
        availableCopies: parsedCopies,
        shelfLocation: typeof shelfLocation === 'string' ? shelfLocation.trim() : '',
        description: typeof description === 'string' ? description.trim() : '',
        createdAt: now,
        updatedAt: now
      };

      data.books.push(newBook);
      return newBook;
    });
  }

  async function updateBook(bookId, input) {
    return store.update((data) => {
      const book = data.books.find((b) => b.id === bookId);
      if (!book) {
        throw new NotFoundError('Book not found');
      }

      if (input.isbn !== undefined) {
        if (typeof input.isbn !== 'string' || !input.isbn.trim()) {
          throw new BadRequestError('ISBN cannot be empty');
        }
        const cleanIsbn = normalizeIsbn(input.isbn);
        const duplicate = data.books.find((b) => b.id !== bookId && normalizeIsbn(b.isbn) === cleanIsbn);
        if (duplicate) {
          throw new ConflictError(`A book with ISBN ${cleanIsbn} already exists`);
        }
        book.isbn = cleanIsbn;
      }

      if (input.title !== undefined) {
        if (typeof input.title !== 'string' || !input.title.trim()) {
          throw new BadRequestError('Title cannot be empty');
        }
        book.title = input.title.trim();
      }

      if (input.author !== undefined) {
        if (typeof input.author !== 'string' || !input.author.trim()) {
          throw new BadRequestError('Author cannot be empty');
        }
        book.author = input.author.trim();
      }

      if (input.category !== undefined) {
        book.category = typeof input.category === 'string' && input.category.trim() ? input.category.trim() : 'General';
      }

      if (input.publishedYear !== undefined) {
        if (input.publishedYear === null || input.publishedYear === '') {
          book.publishedYear = null;
        } else {
          const parsedYear = Number(input.publishedYear);
          if (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > new Date().getFullYear() + 1) {
            throw new BadRequestError('publishedYear must be a valid 4-digit year');
          }
          book.publishedYear = parsedYear;
        }
      }

      if (input.totalCopies !== undefined) {
        const parsedCopies = Number(input.totalCopies);
        if (!Number.isInteger(parsedCopies) || parsedCopies < 1) {
          throw new BadRequestError('totalCopies must be an integer >= 1');
        }
        const borrowedCount = book.totalCopies - book.availableCopies;
        if (parsedCopies < borrowedCount) {
          throw new ConflictError(
            `Cannot reduce totalCopies below currently borrowed count (${borrowedCount})`
          );
        }
        book.totalCopies = parsedCopies;
        book.availableCopies = parsedCopies - borrowedCount;
      }

      if (input.shelfLocation !== undefined) {
        book.shelfLocation = typeof input.shelfLocation === 'string' ? input.shelfLocation.trim() : '';
      }

      if (input.description !== undefined) {
        book.description = typeof input.description === 'string' ? input.description.trim() : '';
      }

      book.updatedAt = new Date().toISOString();
      return book;
    });
  }

  async function deleteBook(bookId) {
    return store.update((data) => {
      const index = data.books.findIndex((b) => b.id === bookId);
      if (index === -1) {
        throw new NotFoundError('Book not found');
      }

      const activeLoans = data.loans.some((l) => l.bookId === bookId && l.status === 'active');
      if (activeLoans) {
        throw new ConflictError('Cannot delete a book with active loans');
      }

      const [deleted] = data.books.splice(index, 1);
      // Cancel any pending/ready reservations on the deleted book
      for (const reservation of data.reservations) {
        if (reservation.bookId === bookId && (reservation.status === 'pending' || reservation.status === 'ready')) {
          reservation.status = 'cancelled';
          reservation.updatedAt = new Date().toISOString();
        }
      }

      return deleted;
    });
  }

  return {
    listBooks,
    getBookById,
    createBook,
    updateBook,
    deleteBook
  };
}
