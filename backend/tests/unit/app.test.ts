import { describe, expect, it } from 'vitest';
import { app, createApp } from '../../src/app.js';

describe('app skeleton', () => {
  it('exports an express application instance', () => {
    expect(app).toBeDefined();
    expect(typeof createApp).toBe('function');
  });
});
