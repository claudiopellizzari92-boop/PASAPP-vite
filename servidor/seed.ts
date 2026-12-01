import bcrypt from "bcryptjs";
import { db, tasksTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./lib/logger";

const SAMPLE_TASKS = [
  { unitId: 3,  level: "N1", category: "plomeria",       title: "Checar silicon en WC",          description: "Revisar y aplicar silicon alrededor del inodoro y tina",    priority: "normal",    type: "preventivo", status: "pendiente",  assignee: "",      createdAt: "2025-04-28", dueDate: "2025-05-05", history: [{ date: "2025-04-28", action: "Tarea creada", user: "Sistema" }] },
  { unitId: 16, level: "N3", category: "pintura",        title: "Papel tapiz despegado",         description: "Esquina junto a la ventana norte",                          priority: "urgente",   type: "reparacion", status: "en_proceso", assignee: "Pedro",  createdAt: "2025-04-25", dueDate: "2025-05-01", history: [{ date: "2025-04-25", action: "Tarea creada", user: "Sistema" }, { date: "2025-04-26", action: "Estado cambiado a En proceso", user: "Pedro" }] },
  { unitId: 12, level: "N2", category: "electricidad",   title: "Foco fundido en cocina",        description: "Reemplazar foco LED, llevar escalera",                      priority: "normal",    type: "reparacion", status: "pendiente",  assignee: "",      createdAt: "2025-04-29", dueDate: "2025-05-03", history: [{ date: "2025-04-29", action: "Tarea creada", user: "Sistema" }] },
  { unitId: 1,  level: "N1", category: "hvac",           title: "Limpieza filtros A/C",          description: "Mantenimiento semestral de aires acondicionados",            priority: "programado", type: "preventivo", status: "completado",  assignee: "Jorge",  createdAt: "2025-04-10", dueDate: "2025-04-20", history: [{ date: "2025-04-10", action: "Tarea creada", user: "Sistema" }, { date: "2025-04-18", action: "Estado cambiado a En proceso", user: "Jorge" }, { date: "2025-04-20", action: "Tarea completada", user: "Jorge" }] },
  { unitId: 20, level: "N2", category: "carpinteria",    title: "Bisagra puerta baño rota",      description: "Cambiar bisagra inferior, puerta baño principal",            priority: "urgente",   type: "reparacion", status: "pendiente",  assignee: "Pedro",  createdAt: "2025-04-30", dueDate: "2025-05-02", history: [{ date: "2025-04-30", action: "Tarea creada", user: "Sistema" }] },
  { unitId: 10, level: "N1", category: "plomeria",       title: "Llave que gotea en cocina",     description: "Llave caliente, goteo constante",                           priority: "normal",    type: "reparacion", status: "en_proceso", assignee: "Jorge",  createdAt: "2025-04-27", dueDate: "2025-05-04", history: [{ date: "2025-04-27", action: "Tarea creada", user: "Sistema" }, { date: "2025-04-28", action: "Estado cambiado a En proceso", user: "Jorge" }] },
];

const DEFAULT_USERS = [
  { username: "admin", displayName: "Administrador", password: "porta2025" },
];

export async function seedIfEmpty() {
  await seedUsers();
  await seedTasks();
}

async function seedUsers() {
  logger.info("Upserting default users");
  let created = 0;
  for (const u of DEFAULT_USERS) {
    const existing = await db.select().from(usersTable).where(eq(usersTable.username, u.username)).limit(1);
    if (existing.length === 0) {
      const passwordHash = await bcrypt.hash(u.password, 10);
      await db.insert(usersTable).values({
        username: u.username,
        displayName: u.displayName,
        passwordHash,
      });
      created++;
    }
  }
  logger.info({ created }, "Default users upserted");
}

async function seedTasks() {
  const existing = await db.select().from(tasksTable).limit(1);
  if (existing.length > 0) {
    logger.info("Tasks already seeded, skipping");
    return;
  }

  logger.info("Seeding database with sample tasks");
  await db.insert(tasksTable).values(SAMPLE_TASKS);
  logger.info({ count: SAMPLE_TASKS.length }, "Sample tasks inserted");
}
