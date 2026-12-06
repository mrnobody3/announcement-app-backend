// Extends zod with `.openapi()` before any schema is created.
// zod v4 copies methods onto each schema instance, so schemas created before
// extendZodWithOpenApi() would not get `.openapi()`. Import `z` from here.
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export { z };
