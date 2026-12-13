import { endpoint } from "@/src/server/http";
import { dashboardQuery, getDashboard } from "@/src/server/services/necesidades";

export const GET = endpoint(dashboardQuery, getDashboard);
