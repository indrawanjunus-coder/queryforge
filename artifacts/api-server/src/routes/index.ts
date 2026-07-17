import { Router } from "express";
import healthRouter from "./health";
import dbRouter from "./db";
import reportsRouter from "./reports";
import authRouter from "./auth";
import usersRouter from "./users";
import rolesRouter from "./roles";
import dbAdminRouter from "./dbAdmin";

const router = Router();

router.use("/health", healthRouter);
router.use("/auth", authRouter);
router.use("/db", dbRouter);
router.use("/reports", reportsRouter);
router.use("/users", usersRouter);
router.use("/roles", rolesRouter);
router.use("/db-admin", dbAdminRouter);

export default router;
