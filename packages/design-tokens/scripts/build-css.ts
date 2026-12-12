import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { renderTokensCss } from "../src/css";

const out = join(import.meta.dirname, "..", "tokens.css");
writeFileSync(out, renderTokensCss());
console.log(`Wrote ${out}`);
