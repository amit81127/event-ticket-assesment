import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('Health probes (integration)', () => {
  it('GET /health returns 200 with success, message, and current environment', async () => {
    const app = createApp({ nodeEnv: 'production' });

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'Event Ticket API is running',
      environment: 'production',
    });
  });

  it('GET /api/health/live returns 200 even when DB is down or shutting down', async () => {
    const app = createApp({
      isShuttingDown: () => true,
      checkDatabaseReady: () => Promise.resolve(false),
    });

    const response = await request(app).get('/api/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready returns 200 when DB is reachable and not shutting down', async () => {
    const app = createApp({
      isShuttingDown: () => false,
      checkDatabaseReady: () => Promise.resolve(true),
    });

    const response = await request(app).get('/api/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready' });
  });

  it('GET /api/health/ready returns 503 when DB ping returns false or rejects', async () => {
    const downApp = createApp({
      isShuttingDown: () => false,
      checkDatabaseReady: () => Promise.resolve(false),
    });
    const downRes = await request(downApp).get('/api/health/ready');
    expect(downRes.status).toBe(503);
    expect(downRes.body).toEqual({ status: 'unavailable' });

    const errorApp = createApp({
      isShuttingDown: () => false,
      checkDatabaseReady: () => Promise.reject(new Error('DB timeout')),
    });
    const errorRes = await request(errorApp).get('/api/health/ready');
    expect(errorRes.status).toBe(503);
    expect(errorRes.body).toEqual({ status: 'unavailable' });
  });

  it('GET /api/health/ready returns 503 when server is draining', async () => {
    let draining = false;
    const app = createApp({
      isShuttingDown: () => draining,
      checkDatabaseReady: () => Promise.resolve(true),
    });

    const upRes = await request(app).get('/api/health/ready');
    expect(upRes.status).toBe(200);

    draining = true;
    const drainingRes = await request(app).get('/api/health/ready');
    expect(drainingRes.status).toBe(503);
    expect(drainingRes.body).toEqual({ status: 'draining' });
  });
});
