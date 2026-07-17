import { Router } from "express";
import healthRouter   from "./health";
import dbRouter       from "./db";
import reportsRouter  from "./reports";
import authRouter     from "./auth";
import usersRouter    from "./users";
import rolesRouter    from "./roles";
import dbAdminRouter  from "./dbAdmin";
import settingsRouter from "./settings";
import logsRouter     from "./logs";
import foldersRouter  from "./folders";
import laporanRouter  from "./laporan";

const router = Router();

router.use("/health",   healthRouter);
router.use("/auth",     authRouter);
router.use("/db",       dbRouter);
router.use("/reports",  reportsRouter);
router.use("/users",    usersRouter);
router.use("/roles",    rolesRouter);
router.use("/db-admin", dbAdminRouter);
router.use("/settings", settingsRouter);
router.use("/logs",     logsRouter);
router.use("/folders",  foldersRouter);
router.use("/laporan",  laporanRouter);

export default router;
