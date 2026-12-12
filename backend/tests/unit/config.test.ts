import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/index.js';

const validBaseEnv = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/event_ticket_booking?replicaSet=rs0',
  JWT_SECRET: 'super-secret-key-with-at-least-32-characters',
  CORS_ORIGIN: 'http://localhost:5173',
};

describe('parseEnv', () => {
  it('parses valid environment variables and applies defaults', () => {
    const config = parseEnv(validBaseEnv);

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3000,
      mongodbUri: validBaseEnv.MONGODB_URI,
      jwtSecret: validBaseEnv.JWT_SECRET,
      jwtExpiresIn: '1h',
      corsOrigins: ['http://localhost:5173'],
      logLevel: 'info',
    });
    expect(config.cookieDomain).toBeUndefined();
  });

  it('parses explicit optional values and multiple comma-separated CORS origins', () => {
    const config = parseEnv({
      ...validBaseEnv,
      NODE_ENV: 'production',
      PORT: '8080',
      JWT_EXPIRES_IN: '30m',
      CORS_ORIGIN: 'https://app.example.com, https://admin.example.com',
      COOKIE_DOMAIN: '.example.com',
      LOG_LEVEL: 'warn',
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      port: 8080,
      mongodbUri: validBaseEnv.MONGODB_URI,
      jwtSecret: validBaseEnv.JWT_SECRET,
      jwtExpiresIn: '30m',
      corsOrigins: ['https://app.example.com', 'https://admin.example.com'],
      cookieDomain: '.example.com',
      logLevel: 'warn',
    });
  });

  it('treats an empty COOKIE_DOMAIN as undefined', () => {
    const config = parseEnv({
      ...validBaseEnv,
      COOKIE_DOMAIN: '   ',
    });

    expect(config.cookieDomain).toBeUndefined();
  });

  it('throws when MONGODB_URI is missing or not a mongodb URI', () => {
    expect(() => parseEnv({ ...validBaseEnv, MONGODB_URI: '' })).toThrow(/MONGODB_URI/);
    expect(() =>
      parseEnv({ ...validBaseEnv, MONGODB_URI: 'postgres://localhost:5432/db' }),
    ).toThrow(/MONGODB_URI/);
  });

  it('throws when JWT_SECRET is missing or shorter than 32 characters', () => {
    expect(() => parseEnv({ ...validBaseEnv, JWT_SECRET: 'too-short' })).toThrow(/JWT_SECRET/);
  });

  it('throws when PORT or LOG_LEVEL or CORS_ORIGIN is invalid', () => {
    expect(() => parseEnv({ ...validBaseEnv, PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ ...validBaseEnv, LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
    expect(() => parseEnv({ ...validBaseEnv, CORS_ORIGIN: 'ftp://example.com' })).toThrow(
      /CORS_ORIGIN/,
    );
  });
});
