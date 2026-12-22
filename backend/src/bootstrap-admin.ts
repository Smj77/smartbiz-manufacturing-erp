import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { PrismaClient } from "@prisma/client";
import { hashPassword, passwordPolicy } from "./security";

const prisma = new PrismaClient();
const rl = createInterface({ input: stdin, output: stdout });
async function secret(prompt: string) {
  stdout.write(prompt);
  if (!stdin.isTTY) throw new Error("Run this command in an interactive terminal so the password can be entered securely.");
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise<string>((resolve) => {
    let value = "";
    const onData = (buffer: Buffer) => {
      for (const char of buffer.toString("utf8")) {
        if (char === "\r" || char === "\n") { stdin.off("data", onData); stdin.setRawMode(false); stdout.write("\n"); resolve(value); return; }
        if (char === "\u0003") { stdin.off("data", onData); stdin.setRawMode(false); process.exit(130); }
        if (char === "\u007f") value = value.slice(0, -1); else value += char;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() { try {
  const companies = await prisma.company.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  if (!companies.length) throw new Error("No company exists. Create the company record before bootstrapping an administrator.");
  const company = companies.length === 1 ? companies[0] : companies[Number(await rl.question(`Choose company number (1-${companies.length}): `)) - 1];
  if (!company) throw new Error("Invalid company selection.");
  const existing = await prisma.user.count({ where: { companyId: company.id } });
  if (existing) throw new Error("This company already has users. Bootstrap is allowed only for the first user.");
  const fullName = (await rl.question("Administrator full name: ")).trim();
  const email = (await rl.question("Administrator email: ")).trim().toLowerCase();
  const username = (await rl.question("Administrator username: ")).trim();
  const password = await secret("Password (hidden): ");
  const confirmation = await secret("Confirm password (hidden): ");
  if (!fullName || !email || !username) throw new Error("Name, email, and username are required.");
  if (!passwordPolicy(password)) throw new Error("Password must be 12–200 characters and include at least three character types.");
  if (password !== confirmation) throw new Error("Passwords do not match.");
  const role = await prisma.role.findFirst({ where: { companyId: company.id, name: "Super Admin", isSystem: true } });
  if (!role) throw new Error("The seeded Super Admin role is missing. Apply database/add_settings_administration.sql first.");
  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { companyId: company.id, fullName, username, email, passwordHash, isActive: true } });
    await tx.userRole.create({ data: { companyId: company.id, userId: user.id, roleId: role.id } });
    await tx.auditLog.create({ data: { companyId: company.id, actorUserId: user.id, action: "admin.bootstrap", entityType: "User", entityId: user.id } });
  });
  stdout.write(`Administrator created for ${company.name}. Sign in through SmartBiz.\n`);
} catch (error) {
  stdout.write(`${error instanceof Error ? error.message : "Could not create administrator."}\n`);
  process.exitCode = 1;
} finally {
  rl.close();
  await prisma.$disconnect();
} }
void main();
