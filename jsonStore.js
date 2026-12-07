import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_DATA = {
  books: [],
  users: [],
  loans: [],
  reservations: []
};

function cloneDefaultData() {
  return {
    books: [],
    users: [],
    loans: [],
    reservations: []
  };
}

/**
 * Thread-safe (async-serialized) JSON file store with atomic writes.
 */
export class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this._queue = Promise.resolve();
  }

  async init() {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });

    try {
      await fs.access(this.filePath);
    } catch {
      await this._writeFileAtomic(cloneDefaultData());
    }
  }

  async read() {
    await this.init();
    const raw = await fs.readFile(this.filePath, 'utf8');
    if (!raw.trim()) {
      return cloneDefaultData();
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_DATA,
      ...parsed
    };
  }

  /**
   * Serializes read-modify-write operations so concurrent requests do not overwrite each other.
   */
  update(mutator) {
    const run = this._queue.then(async () => {
      const data = await this.read();
      const result = await mutator(data);
      await this._writeFileAtomic(data);
      return result;
    });

    // Keep the queue alive even if a single mutator rejects
    this._queue = run.catch(() => {});
    return run;
  }

  async reset(initialData = cloneDefaultData()) {
    return this.update((data) => {
      data.books = initialData.books ? [...initialData.books] : [];
      data.users = initialData.users ? [...initialData.users] : [];
      data.loans = initialData.loans ? [...initialData.loans] : [];
      data.reservations = initialData.reservations ? [...initialData.reservations] : [];
    });
  }

  async _writeFileAtomic(data) {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    const payload = JSON.stringify(data, null, 2);
    await fs.writeFile(tempPath, payload, 'utf8');
    await fs.rename(tempPath, this.filePath);
  }
}
