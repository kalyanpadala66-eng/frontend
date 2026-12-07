import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  dataFile: process.env.DATA_FILE || path.join(ROOT_DIR, 'data', 'library.json'),
  jwtSecret: process.env.JWT_SECRET || 'dev-library-secret-change-in-production',
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN) || 60 * 60 * 24, // 24 hours
  loanPeriodDays: Number(process.env.LOAN_PERIOD_DAYS) || 14,
  maxActiveLoansPerMember: Number(process.env.MAX_ACTIVE_LOANS) || 5,
  dailyFineRate: Number(process.env.DAILY_FINE_RATE) || 1.0,
  maxRenewals: Number(process.env.MAX_RENEWALS) || 2
};
