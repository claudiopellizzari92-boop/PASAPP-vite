import { Router, type IRouter, type Request } from "express";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { z } from "zod";
import { requireAdmin, type JwtPayload } from "../lib/auth";

const router: IRouter = Router();

const CreateUserBody = z.object({
  username: z.string().min(2).max(32),
  password: z.string().min(4),
  displayName: z.string().min(1).max(64),
});

const UpdateUserBody = z.object({
  password: z.string().min(4).optional(),
  displayName: z.string().min(1).max(64).optional(),
});

router.get("/users", requireAdmin, async (req, res): Promise<void> => {
  const users = await db
    .select({
      id: usersTable.id,
      username: usersTable.username,
      displayName: usersTable.displayName,
    })
    .from(usersTable)
    .orderBy(usersTable.id);

  res.json(users);
});

router.post("/users", requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Datos inválidos" });
    return;
  }

  const { username, password, displayName } = parsed.data;
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const [user] = await db
      .insert(usersTable)
      .values({ username: username.toLowerCase().trim(), passwordHash, displayName })
      .returning({ id: usersTable.id, username: usersTable.username, displayName: usersTable.displayName });

    req.log.info({ username: user.username }, "User created");
    res.status(201).json(user);
  } catch {
    res.status(400).json({ error: "El nombre de usuario ya existe" });
  }
});

router.patch("/users/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const parsed = UpdateUserBody.safeParse(req.body);
  if (!parsed.success || (!parsed.data.password && !parsed.data.displayName)) {
    res.status(400).json({ error: "Datos inválidos" });
    return;
  }

  const updates: Partial<{ passwordHash: string; displayName: string }> = {};
  if (parsed.data.password) {
    updates.passwordHash = await bcrypt.hash(parsed.data.password, 10);
  }
  if (parsed.data.displayName) {
    updates.displayName = parsed.data.displayName;
  }

  const [user] = await db
    .update(usersTable)
    .set(updates)
    .where(eq(usersTable.id, id))
    .returning({ id: usersTable.id, username: usersTable.username, displayName: usersTable.displayName });

  if (!user) {
    res.status(404).json({ error: "Usuario no encontrado" });
    return;
  }

  req.log.info({ id, username: user.username }, "User updated");
  res.json(user);
});

router.delete("/users/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const self = (req as Request & { user: JwtPayload }).user;
  const [existing] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Usuario no encontrado" });
    return;
  }
  if (existing.username === self.username) {
    res.status(400).json({ error: "No puedes eliminar tu propio usuario" });
    return;
  }

  await db.delete(usersTable).where(eq(usersTable.id, id));
  req.log.info({ id, username: existing.username }, "User deleted");
  res.status(204).send();
});

export default router;
