import { endpoint } from "@/src/server/http";
import { listSuppliers, newSupplier, registerSupplier, supplierQuery } from "@/src/server/services/proveedores";

export const GET = endpoint(supplierQuery, listSuppliers);
export const POST = endpoint(newSupplier, registerSupplier);
