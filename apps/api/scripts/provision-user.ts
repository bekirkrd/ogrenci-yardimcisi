import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import argon2 from 'argon2';
import { isEmail } from 'class-validator';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.AUTH_PROVISION_EMAIL?.trim().toLowerCase();
  const password = process.env.AUTH_PROVISION_PASSWORD;
  const role = process.env.AUTH_PROVISION_ROLE;

  if (
    !email ||
    !isEmail(email) ||
    !password ||
    password.length < 12 ||
    password.length > 128 ||
    (role !== UserRole.ADMIN && role !== UserRole.REPRESENTATIVE)
  ) {
    throw new Error('Required provisioning environment values are invalid');
  }

  const passwordHash = await argon2.hash(password, {
    type: 2,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
  });
  const now = new Date();

  await prisma.$transaction(
    async (transaction) => {
      const adminCount = await transaction.user.count({
        where: { role: UserRole.ADMIN },
      });

      if (
        (role === UserRole.ADMIN && adminCount > 0) ||
        (role === UserRole.REPRESENTATIVE && adminCount === 0)
      ) {
        throw new Error('Privileged role cannot be provisioned in this state');
      }

      const user = await transaction.user.create({
        data: {
          email,
          passwordHash,
          role,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: { actorId: user.id, action: 'PRIVILEGED_USER_PROVISIONED' },
      });
    },
    { isolationLevel: 'Serializable' },
  );
}

void main()
  .then(async () => {
    console.info('Privileged account provisioned; MFA is required at first login.');
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    console.error(`Provisioning failed (${errorName}); secret values were not logged.`);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
