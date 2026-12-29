import { execFile, spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

// Ugovor sa procesorom je opisan u processor/README.md.

/** Program i njegovi početni argumenti, npr. `["processor/.venv/bin/enlarge"]`. */
export type Command = readonly [string, ...string[]];

export interface Progress {
  phase: string;
  percent: number;
}

export interface ProcessorResult {
  width: number;
  height: number;
  bytes: number;
}

/** Šema parametara iz `enlarge describe`; servis koristi samo podrazumevane vrednosti. */
export interface ProcessorSchema {
  schemaVersion: number;
  models: unknown[];
  params: { name: string; default: unknown }[];
}

/** Greška čija je poruka napisana za korisnika i sme da se upiše na posao. */
export class ProcessorError extends Error {}

type Line =
  | ({ type: "progress" } & Progress)
  | ({ type: "result" } & ProcessorResult)
  | { type: "error"; code: string; message: string };

export async function describeProcessor([program, ...args]: Command): Promise<ProcessorSchema> {
  const { stdout } = await promisify(execFile)(program, [...args, "describe"], {
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

export interface RunOptions {
  command: Command;
  /** Folder samo za ovu obradu; ovde nastaje sve što procesor upisuje, i njegovi međurezultati. */
  dir: string;
  input: string;
  output: string;
  params: Record<string, unknown>;
  signal: AbortSignal;
  onProgress(progress: Progress): Promise<void>;
}

/**
 * Pokreće jednu obradu i vraća se tek kad je podproces stvarno završen, pa ko broji pozive
 * broji i procese. Prekid je SIGKILL: SIGTERM čeka kraj pločice, a fajlove ionako briše onaj
 * ko je napravio `dir`.
 */
export async function runProcessor(options: RunOptions): Promise<ProcessorResult> {
  const { dir, input, output, signal } = options;
  const [program, ...args] = options.command;
  const paramsFile = join(dir, "params.json");
  await writeFile(paramsFile, JSON.stringify(options.params));
  signal.throwIfAborted();

  const child = spawn(
    program,
    [...args, "run", input, output, "--params-json", paramsFile, "--progress-json"],
    { env: { ...process.env, TMPDIR: dir }, stdio: ["ignore", "pipe", "pipe"] },
  );
  const closed = new Promise<string>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, killedBy) => resolve(killedBy ?? `kod ${code}`));
  });
  closed.catch(() => {}); // greška se čeka niže; ovde samo da ne bude „unhandled"
  const kill = () => child.kill("SIGKILL");
  signal.addEventListener("abort", kill, { once: true });

  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-2000);
  });

  try {
    let result: ProcessorResult | undefined;
    let failure: string | undefined;
    for await (const text of createInterface({ input: child.stdout })) {
      const line = parseLine(text);
      if (line?.type === "progress") await options.onProgress(line);
      else if (line?.type === "result") result = line;
      else if (line?.type === "error") failure = line.message;
    }
    const exit = await closed;
    signal.throwIfAborted();
    if (failure) throw new ProcessorError(failure);
    if (result && exit === "kod 0") return result;
    const details = stderr.trim().split("\n").at(-1);
    throw new ProcessorError(
      `Procesor je prekinut bez rezultata (${exit})${details ? `: ${details}` : "."}`,
    );
  } finally {
    signal.removeEventListener("abort", kill);
    kill();
    await closed.catch(() => {});
  }
}

function parseLine(text: string): Line | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // biblioteke ponekad ispišu upozorenje na standardni izlaz
  }
}
