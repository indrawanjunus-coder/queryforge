import { Router, type IRouter } from "express";
import healthRouter from "./health";
import dbRouter from "./db";
import reportsRouter from "./reports";

const router: IRouter = Router();

router.use(healthRouter);
router.use(dbRouter);
router.use(reportsRouter);

export default router;
