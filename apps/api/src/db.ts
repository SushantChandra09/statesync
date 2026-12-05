import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";

export type Database = PrismaClient;
export type Transaction = Prisma.TransactionClient;

export const createDatabase = (connectionString: string): Database => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

export const toJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
