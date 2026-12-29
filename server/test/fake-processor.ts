// Lažni `enlarge`: isti redovi na izlazu, bez obrade. Ponašanje se bira parametrima.
import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const emit = (line: object) => console.log(JSON.stringify(line));

const [command, input = "", output = "", , paramsFile = ""] = process.argv.slice(2);
if (command === "describe") {
  const defaults = { model: "general", scale: 4, format: "png", threads: 0 };
  emit({
    schemaVersion: 1,
    models: [],
    params: Object.entries(defaults).map(([name, value]) => ({ name, default: value })),
  });
  process.exit();
}

const params = JSON.parse(readFileSync(paramsFile, "utf8"));
const note = (what: string) => {
  if (params.journal) appendFileSync(params.journal, `${what} ${params.threads}\n`);
};
note("start");
console.log("ovo nije JSON red");
writeFileSync(join(process.env.TMPDIR ?? "", "medjurezultat"), "x");
for (let step = 0; params.hang || step < (params.steps ?? 2); step++) {
  emit({ type: "progress", phase: "upscale", percent: Math.min(99, step * 10 + 5) });
  await sleep(params.stepMs ?? 20);
}
note("end");
if (params.crash) {
  console.error("nema memorije");
  process.exit(3);
}
if (params.fail) {
  emit({ type: "error", code: "invalid_params", message: params.fail });
  process.exit(1);
}
copyFileSync(input, output);
emit({ type: "result", width: 40, height: 20, bytes: readFileSync(output).length });
