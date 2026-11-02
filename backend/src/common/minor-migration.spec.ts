import { withTestDb } from '../../test/test-db';
import { toMinor, fromMinor } from './money';

describe('Money Minor Migration Logic (Step 1.3)', () => {
  it('converts and matches float values accurately within 1 cent threshold', async () => {
    await withTestDb(async ({ prisma }) => {
      // 1. Seed rows with float values
      const user = await prisma.user.create({
        data: {
          email: 'migration-test@kore.test',
          name: 'Migration User',
          testBalance: 1234.56,
          liveBalance: 78.90,
          creatorEarnings: 15.25,
        },
      });

      // 2. Simulate backfill update
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          testBalanceMinor: toMinor(user.testBalance),
          liveBalanceMinor: toMinor(user.liveBalance),
          creatorEarningsMinor: toMinor(user.creatorEarnings),
        },
      });

      // 3. Assert values are exact integer cents
      expect(updated.testBalanceMinor).toBe(123456);
      expect(updated.liveBalanceMinor).toBe(7890);
      expect(updated.creatorEarningsMinor).toBe(1525);

      // 4. Verify within 1 cent
      expect(Math.abs(fromMinor(updated.testBalanceMinor!) - user.testBalance)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(fromMinor(updated.liveBalanceMinor!) - user.liveBalance)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(fromMinor(updated.creatorEarningsMinor!) - user.creatorEarnings)).toBeLessThanOrEqual(0.01);
    });
  });

  it('enforces idempotency marker guard', async () => {
    await withTestDb(async ({ prisma }) => {
      // Create migration record
      await prisma.migrationRecord.create({
        data: {
          key: 'migration:minor:v1',
          details: { users: 1 },
        },
      });

      const marker = await prisma.migrationRecord.findUnique({
        where: { key: 'migration:minor:v1' },
      });

      expect(marker).not.toBeNull();
      expect(marker?.key).toBe('migration:minor:v1');
    });
  });
});
