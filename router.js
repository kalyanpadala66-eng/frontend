import { NotFoundError } from '../utils/errors.js';
import { parseQuery, readJsonBody, sendError, sendJson } from '../utils/http.js';

export class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const segments = pattern.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), pattern, segments, handler });
  }

  get(pattern, handler) {
    this.add('GET', pattern, handler);
  }

  post(pattern, handler) {
    this.add('POST', pattern, handler);
  }

  put(pattern, handler) {
    this.add('PUT', pattern, handler);
  }

  patch(pattern, handler) {
    this.add('PATCH', pattern, handler);
  }

  delete(pattern, handler) {
    this.add('DELETE', pattern, handler);
  }

  match(method, pathname) {
    const reqSegments = pathname.split('/').filter(Boolean);

    for (const route of this.routes) {
      if (route.method !== method) continue;
      if (route.segments.length !== reqSegments.length) continue;

      const params = {};
      let matched = true;

      for (let i = 0; i < route.segments.length; i += 1) {
        const expected = route.segments[i];
        const actual = reqSegments[i];
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          matched = false;
          break;
        }
      }

      if (matched) {
        return { handler: route.handler, params };
      }
    }

    return null;
  }

  async handle(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
      res.end();
      return;
    }

    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const match = this.match(req.method.toUpperCase(), pathname);

      if (!match) {
        throw new NotFoundError(`Route ${req.method} ${pathname} not found`);
      }

      const query = parseQuery(url.searchParams);
      const needsBody = ['POST', 'PUT', 'PATCH'].includes(req.method.toUpperCase());
      const body = needsBody ? await readJsonBody(req) : {};

      await match.handler({
        req,
        res,
        params: match.params,
        query,
        body,
        send: (statusCode, data) => sendJson(res, statusCode, data)
      });
    } catch (error) {
      if (!error.statusCode) {
        console.error('Unhandled error:', error);
      }
      sendError(res, error);
    }
  }
}
