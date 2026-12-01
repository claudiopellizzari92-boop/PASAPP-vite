// servidor/app.ts — Porta al Sole
// 2026-12-01: adaptado para correr en Vercel (antes en Render). Sin pino-http ni la
// carpeta local de subidas (todas las fotos están en Cloudinary).
import express, { type Express } from "express";
import cors from "cors";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

// Algunas rutas usan req.log (antes lo ponía pino-http)
app.use((req, _res, next) => { (req as any).log = logger; next(); });
app.use(cors());
// Vercel acepta hasta 4,5 MB por pedido: las facturas grandes suben directo a Cloudinary
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

app.use("/api", router);

export default app;
