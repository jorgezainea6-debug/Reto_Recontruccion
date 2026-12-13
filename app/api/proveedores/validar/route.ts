import { endpoint } from "@/src/server/http";
import { query } from "@/src/server/db/postgres";
import { prepareSupplier, supplierReview, validateSupplier } from "@/src/server/services/proveedores";

export const POST = endpoint(supplierReview, validateSupplier, false, 65536, fields => prepareSupplier({ query }, fields));
