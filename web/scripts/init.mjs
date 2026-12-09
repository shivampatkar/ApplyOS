import { closeSync, openSync } from "node:fs";
closeSync(openSync(new URL("../prisma/applyos.db", import.meta.url), "a"));
