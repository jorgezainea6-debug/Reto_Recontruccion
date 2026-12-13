import { download } from "@/src/server/http";
import { documentQuery, readDocument } from "@/src/server/services/documentos";

export const GET = download(readDocument, documentQuery);
