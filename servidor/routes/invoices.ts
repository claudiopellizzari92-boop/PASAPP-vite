import { Router, type IRouter } from "express";
import type { Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import type { JwtPayload } from "../lib/auth";
import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const router: IRouter = Router();

const userOf = (req: Request): JwtPayload | undefined =>
  (req as Request & { user?: JwtPayload }).user;

/** A quien hay que entregarle la factura a fin de mes. */
const Destino = z.enum(["mbl", "condominio"]);

// 2026-12-01: acepta imagen o PDF. Lo normal es que el archivo ya venga subido
// directo a Cloudinary desde la app (photoUrl), porque Vercel limita los pedidos a
// 4,5 MB; «data» (base64) queda para archivos chicos.
const CreateInvoiceBody = z.object({
  vendor:    z.string().trim().min(1, "Falta el proveedor").max(120),
  destino:   Destino,
  amountAwg: z.number().positive().max(1_000_000).optional(),
  notes:     z.string().max(1000).optional(),
  data:      z.string().regex(/^data:(image\/[a-z+.-]+|application\/pdf);base64,/, "Se requiere una imagen o un PDF").optional(),
  photoUrl:  z.string().url().optional(),
  fileType:  z.enum(["image", "pdf"]).optional(),
  pageCount: z.number().int().min(1).max(500).optional(),
}).refine(b => b.data || b.photoUrl, { message: "Falta el archivo de la factura" });

const UpdateInvoiceBody = z.object({
  vendor:    z.string().trim().min(1).max(120).optional(),
  destino:   Destino.optional(),
  amountAwg: z.number().positive().max(1_000_000).nullable().optional(),
  notes:     z.string().max(1000).optional(),
});

/** NUMERIC de Postgres llega como string: convertir sin perder el null. */
const toNum = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

const rowsOf = (result: unknown): any[] =>
  (result as any)?.rows ?? (result as any) ?? [];

const CAMPOS = sql`
  id,
  uploaded_by AS "uploadedBy",
  vendor,
  destino,
  amount_awg  AS "amountAwg",
  notes,
  photo_url   AS "photoUrl",
  COALESCE(file_type, 'image') AS "fileType",
  COALESCE(page_count, 1)      AS "pageCount",
  created_at  AS "createdAt"
`;

/**
 * GET /api/invoices
 *
 * El admin ve todas; cada tecnico ve solo las suyas. El filtro va en el SQL
 * a proposito: si viviera en el frontend, bastaria con conocer la URL para
 * leer las facturas de los demas.
 */
router.get("/invoices", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }

  const esAdmin = user.username === "admin";

  try {
    const result = await db.execute(sql`
      SELECT ${CAMPOS}
      FROM invoices
      WHERE ${esAdmin ? sql`TRUE` : sql`uploaded_by = ${user.username}`}
      ORDER BY created_at DESC
      LIMIT 500
    `);

    res.json(rowsOf(result).map(r => ({ ...r, amountAwg: toNum(r.amountAwg) })));
  } catch (err) {
    logger.error({ err }, "Error listando facturas");
    res.status(500).json({ error: "Error al leer las facturas" });
  }
});

/**
 * POST /api/invoices
 * Body: { vendor, destino, amountAwg?, notes?, data }  ·  data = imagen base64
 *
 * La factura es solo respaldo documental: no genera un gasto. Los gastos siguen
 * viniendo de QuickBooks, que es la fuente de verdad contable.
 */
router.post("/invoices", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }

  const parsed = CreateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { vendor, destino, amountAwg, notes, data } = parsed.data;
  let fileType: "image" | "pdf" = parsed.data.fileType ?? "image";
  let pageCount = parsed.data.pageCount ?? 1;

  let photoUrl: string;
  if (parsed.data.photoUrl) {
    // Subido directo desde la app: solo se aceptan archivos de NUESTRA cuenta de Cloudinary
    const propio = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`;
    if (!parsed.data.photoUrl.startsWith(propio)) {
      res.status(400).json({ error: "Archivo de origen no válido" });
      return;
    }
    photoUrl = parsed.data.photoUrl;
  } else {
    const esPdf = data!.startsWith("data:application/pdf");
    fileType = esPdf ? "pdf" : "image";
    try {
      const result = await cloudinary.uploader.upload(data!, {
        folder: `porta-al-sole/invoices/${destino}`,
        public_id: `${user.username}_${Date.now()}`,
        overwrite: false,
        resource_type: "image",
        ...(esPdf ? {} : { transformation: [{ quality: "auto", fetch_format: "auto" }] }),
      });
      photoUrl = result.secure_url;
      pageCount = esPdf ? Math.max(1, Number((result as any).pages) || 1) : 1;
    } catch (err) {
      logger.error({ err }, "Cloudinary upload failed (invoices)");
      res.status(500).json({ error: "Error al subir el archivo de la factura" });
      return;
    }
  }

  // La foto ya esta en Cloudinary: si el INSERT falla queda huerfana, pero es
  // preferible a perder la factura que el tecnico acaba de fotografiar.
  try {
    const result = await db.execute(sql`
      INSERT INTO invoices (uploaded_by, vendor, destino, amount_awg, notes, photo_url, file_type, page_count)
      VALUES (${user.username}, ${vendor}, ${destino}, ${amountAwg ?? null}, ${notes ?? ""}, ${photoUrl}, ${fileType}, ${pageCount})
      RETURNING ${CAMPOS}
    `);

    const row = rowsOf(result)[0];
    res.status(201).json({ ...row, amountAwg: toNum(row?.amountAwg) });
  } catch (err) {
    logger.error({ err, photoUrl }, "Error guardando la factura");
    res.status(500).json({ error: "La foto se subio pero no se pudo guardar la factura" });
  }
});

/**
 * POST /api/invoices/firma
 * Firma para que la app suba la factura DIRECTO a Cloudinary (sin pasar por el
 * servidor, que en Vercel acepta como máximo 4,5 MB por pedido).
 */
router.post("/invoices/firma", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }
  const destino = Destino.safeParse(req.body?.destino);
  if (!destino.success) { res.status(400).json({ error: "Elegí si es de MBL o del Condominio" }); return; }
  const timestamp = Math.round(Date.now() / 1000);
  const params = {
    folder: `porta-al-sole/invoices/${destino.data}`,
    public_id: `${user.username}_${Date.now()}`,
    timestamp,
  };
  const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET as string);
  res.json({ ...params, signature, apiKey: process.env.CLOUDINARY_API_KEY, cloudName: process.env.CLOUDINARY_CLOUD_NAME });
});

/**
 * PATCH /api/invoices/:id
 * Corregir datos ya cargados, sobre todo el destino: equivocarse es facil y no
 * tiene sentido obligar a borrar la factura y volver a fotografiarla.
 */
router.patch("/invoices/:id", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }

  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID invalido" }); return; }

  const parsed = UpdateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { vendor, destino, amountAwg, notes } = parsed.data;
  if (vendor === undefined && destino === undefined && amountAwg === undefined && notes === undefined) {
    res.status(400).json({ error: "Nada para actualizar" });
    return;
  }

  const esAdmin = user.username === "admin";

  try {
    // COALESCE deja intactos los campos que no vinieron en el body.
    const result = await db.execute(sql`
      UPDATE invoices SET
        vendor     = COALESCE(${vendor  ?? null}, vendor),
        destino    = COALESCE(${destino ?? null}, destino),
        notes      = COALESCE(${notes   ?? null}, notes),
        amount_awg = ${amountAwg === undefined ? sql`amount_awg` : sql`${amountAwg}`}
      WHERE id = ${id}
        AND ${esAdmin ? sql`TRUE` : sql`uploaded_by = ${user.username}`}
      RETURNING ${CAMPOS}
    `);

    const row = rowsOf(result)[0];
    if (!row) { res.status(404).json({ error: "Factura no encontrada" }); return; }
    res.json({ ...row, amountAwg: toNum(row.amountAwg) });
  } catch (err) {
    logger.error({ err }, "Error actualizando la factura");
    res.status(500).json({ error: "Error al actualizar la factura" });
  }
});

/**
 * DELETE /api/invoices/:id
 * Cada tecnico borra solo las suyas; el admin, cualquiera.
 */
router.delete("/invoices/:id", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }

  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID invalido" }); return; }

  const esAdmin = user.username === "admin";

  try {
    const result = await db.execute(sql`
      DELETE FROM invoices
      WHERE id = ${id}
        AND ${esAdmin ? sql`TRUE` : sql`uploaded_by = ${user.username}`}
      RETURNING id
    `);

    // Sin filas: o no existe, o es de otro tecnico. Se responde igual en ambos
    // casos para no revelar la existencia de facturas ajenas.
    if (rowsOf(result).length === 0) {
      res.status(404).json({ error: "Factura no encontrada" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando la factura");
    res.status(500).json({ error: "Error al borrar la factura" });
  }
});

logger.info("Invoices router loaded");

export default router;
