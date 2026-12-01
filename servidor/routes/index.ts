import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import tasksRouter from "./tasks";
import usersRouter from "./users";
import measurementsRouter from "./measurements";
import reservationsRouter from "./reservations";
import cancellationsRouter from "./cancellations";
import expensesRouter from "./expenses";
import maintTemplatesRouter from "./maintTemplates";
import occupancyRouter from "./occupancy";
import invoicesRouter from "./invoices";
import findingsRouter from "./findings";
import unitAccessRouter from "./unitAccess";
import equiposRouter from "./equipos";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(requireAuth, tasksRouter);
router.use(requireAuth, usersRouter);
router.use(requireAuth, measurementsRouter);
router.use(requireAuth, reservationsRouter);
router.use(requireAuth, cancellationsRouter);
router.use(requireAuth, expensesRouter);
router.use(requireAuth, maintTemplatesRouter);
router.use(requireAuth, occupancyRouter);
router.use(requireAuth, invoicesRouter);
router.use(requireAuth, findingsRouter);
router.use(requireAuth, unitAccessRouter);
router.use(requireAuth, equiposRouter); // 2026-12-01: ficha de equipos por casa

export default router;
