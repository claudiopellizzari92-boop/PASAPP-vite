// Registro simple por consola (Vercel guarda la consola en Logs).
// Antes era pino; en funciones de Vercel conviene algo sin procesos de fondo.
type Datos = Record<string, unknown> | string | undefined;
const escribir = (nivel: "info" | "warn" | "error", a: Datos, b?: string) => {
  const msg = typeof a === "string" ? a : b ?? "";
  const extra = typeof a === "object" && a ? { ...a } : undefined;
  if (extra && (extra as any).err instanceof Error) (extra as any).err = String((extra as any).err?.stack || (extra as any).err);
  if (nivel === "info" && process.env.LOG_LEVEL !== "info") return; // solo avisos y errores
  console[nivel === "info" ? "log" : nivel](`[servidor] ${msg}`, extra ? JSON.stringify(extra) : "");
};
export const logger = {
  info:  (a: Datos, b?: string) => escribir("info", a, b),
  warn:  (a: Datos, b?: string) => escribir("warn", a, b),
  error: (a: Datos, b?: string) => escribir("error", a, b),
  debug: (_a?: Datos, _b?: string) => {},
  child: () => logger,
};
