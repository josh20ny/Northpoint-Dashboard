import { Router, type IRouter } from "express";
import healthRouter from "./health";
import foundationRouter from "./foundation";
import authRouter from "./auth";
import operationsRouter from "./operations";
import importsRouter from "./imports";
import planningCenterRouter from "./planning-center";
import attendanceRouter from "./attendance";
import ministryDataRouter from "./ministry-data";
import scorecardsRouter from "./scorecards";
import metricHealthRouter from "./metric-health";

const router: IRouter = Router();

router.use(healthRouter);
router.use(foundationRouter);
router.use(authRouter);
router.use(importsRouter);
router.use(planningCenterRouter);
router.use(attendanceRouter);
router.use(ministryDataRouter);
router.use(scorecardsRouter);
router.use(metricHealthRouter);
router.use(operationsRouter);

export default router;
