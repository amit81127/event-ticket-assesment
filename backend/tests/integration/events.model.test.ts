import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EventModel, type EventCategory } from '../../src/modules/events/event.model.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';

interface WinningPlanNode {
  stage?: string;
  indexName?: string;
  inputStage?: WinningPlanNode;
}

interface ExplainOutput {
  queryPlanner?: {
    winningPlan?: WinningPlanNode;
  };
}

function findIndexScanName(node: WinningPlanNode | undefined): string | undefined {
  if (!node) {
    return undefined;
  }
  if (node.stage === 'IXSCAN' && node.indexName) {
    return node.indexName;
  }
  return findIndexScanName(node.inputStage);
}

describe('EventModel & ESR Indexes (replica set integration)', () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectToDatabase(replSet.getUri());
    await EventModel.syncIndexes();
  }, 120_000);

  beforeEach(async () => {
    await EventModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  }, 30_000);

  it('creates an event with defaults and normalizes code to uppercase', async () => {
    const startsAt = new Date('2027-05-01T19:00:00.000Z');
    const created = await EventModel.create({
      code: '  rock-2027 ',
      name: 'Rock Night',
      venue: 'Main Arena',
      category: 'concert',
      startsAt,
      price: 4999,
      totalSeats: 200,
      availableSeats: 200,
    });

    expect(created.code).toBe('ROCK-2027');
    expect(created.isArchived).toBe(false);
    expect(created.version).toBe(1);
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
    expect('__v' in created.toObject()).toBe(false);
  });

  it('enforces unique uppercase event codes (11000)', async () => {
    await EventModel.create({
      code: 'CONF-1',
      name: 'Tech Conf',
      venue: 'Hall A',
      category: 'conference',
      startsAt: new Date('2027-06-01T09:00:00.000Z'),
      price: 15000,
      totalSeats: 100,
      availableSeats: 100,
    });

    let caught: unknown;
    try {
      await EventModel.create({
        code: ' conf-1 ',
        name: 'Duplicate Conf',
        venue: 'Hall B',
        category: 'conference',
        startsAt: new Date('2027-06-02T09:00:00.000Z'),
        price: 15000,
        totalSeats: 50,
        availableSeats: 50,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeDefined();
    expect((caught as { code?: number }).code).toBe(11000);
  });

  it('validates category enum, integer constraints, and seat bounds', async () => {
    const base = {
      code: 'VAL-1',
      name: 'Valid Event',
      venue: 'Venue',
      category: 'sports' as EventCategory,
      startsAt: new Date('2027-07-01T12:00:00.000Z'),
      price: 2500,
      totalSeats: 50,
      availableSeats: 50,
    };

    await expect(
      EventModel.create({ ...base, category: 'festival' as EventCategory }),
    ).rejects.toThrow();

    await expect(EventModel.create({ ...base, code: 'VAL-2', price: -1 })).rejects.toThrow();
    await expect(EventModel.create({ ...base, code: 'VAL-3', price: 12.5 })).rejects.toThrow();
    await expect(EventModel.create({ ...base, code: 'VAL-4', totalSeats: 0 })).rejects.toThrow();
    await expect(
      EventModel.create({ ...base, code: 'VAL-5', availableSeats: -1 }),
    ).rejects.toThrow();
    await expect(
      EventModel.create({ ...base, code: 'VAL-6', totalSeats: 10, availableSeats: 11 }),
    ).rejects.toThrow(/availableSeats cannot exceed totalSeats/);
  });

  it('registers all ESR indexes and uses them in query plans', async () => {
    const indexes = await EventModel.collection.indexes();
    const indexNames = indexes.map((idx) => idx.name);

    expect(indexNames).toContain('code_1');
    expect(indexNames).toContain('isArchived_1_startsAt_1__id_1');
    expect(indexNames).toContain('isArchived_1_category_1_startsAt_1__id_1');
    expect(indexNames).toContain('isArchived_1_price_1_startsAt_1');

    const codeIdx = indexes.find((idx) => idx.name === 'code_1');
    expect(codeIdx?.unique).toBe(true);

    await EventModel.create({
      code: 'EXP-1',
      name: 'Explain Show',
      venue: 'Theater 1',
      category: 'theatre',
      startsAt: new Date('2027-08-01T20:00:00.000Z'),
      price: 5000,
      totalSeats: 100,
      availableSeats: 100,
    });

    const upcomingExplain = (await EventModel.find({
      isArchived: false,
      startsAt: { $gt: new Date('2027-01-01T00:00:00.000Z') },
    })
      .sort({ startsAt: 1, _id: 1 })
      .explain('queryPlanner')) as unknown as ExplainOutput;
    expect(findIndexScanName(upcomingExplain.queryPlanner?.winningPlan)).toBe(
      'isArchived_1_startsAt_1__id_1',
    );

    const categoryExplain = (await EventModel.find({
      isArchived: false,
      category: 'theatre',
      startsAt: { $gt: new Date('2027-01-01T00:00:00.000Z') },
    })
      .sort({ startsAt: 1, _id: 1 })
      .explain('queryPlanner')) as unknown as ExplainOutput;
    expect(findIndexScanName(categoryExplain.queryPlanner?.winningPlan)).toBe(
      'isArchived_1_category_1_startsAt_1__id_1',
    );

    const priceExplain = (await EventModel.find({
      isArchived: false,
      price: { $gte: 1000, $lte: 10000 },
      startsAt: { $gt: new Date('2027-01-01T00:00:00.000Z') },
    }).explain('queryPlanner')) as unknown as ExplainOutput;
    expect(findIndexScanName(priceExplain.queryPlanner?.winningPlan)).toBe(
      'isArchived_1_price_1_startsAt_1',
    );
  });
});
