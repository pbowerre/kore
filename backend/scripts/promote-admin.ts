import { PrismaClient, Role } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

// Load .env if present
try {
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch (e) {
  // ignore
}

const prisma = new PrismaClient();

export async function promoteUserToAdmin(
  email: string,
  client?: PrismaClient | any,
): Promise<{ success: boolean; message: string; alreadyAdmin: boolean }> {
  const db = client || prisma;
  const normalizedEmail = email.trim().toLowerCase();

  const user = await db.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user) {
    throw new Error(`User with email "${normalizedEmail}" not found.`);
  }

  if (user.role === Role.ADMIN) {
    const message = `User "${normalizedEmail}" is already an ADMIN (idempotent).`;
    console.log(`[promote-admin] ${message}`);
    return { success: true, message, alreadyAdmin: true };
  }

  await db.user.update({
    where: { id: user.id },
    data: { role: Role.ADMIN },
  });

  const message = `Successfully promoted "${normalizedEmail}" to ADMIN.`;
  console.log(`[promote-admin] ${message}`);
  return { success: true, message, alreadyAdmin: false };
}

if (require.main === module) {
  const emailArg = process.argv[2];
  if (!emailArg) {
    console.error('Usage: npx ts-node scripts/promote-admin.ts <email>');
    process.exit(1);
  }

  promoteUserToAdmin(emailArg)
    .then((result) => {
      console.log(`[promote-admin] Done: ${result.message}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[promote-admin Error] ${err.message || err}`);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
