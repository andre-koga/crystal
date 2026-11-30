import { generateText } from "ai";
import { createRequire } from "node:module";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { loadLanguageModelForUser } from "../src/lib/ai/models";
import { TEACHER_INSTRUCTIONS } from "../src/lib/teacher/prompt";
import {
  evaluateTeacherReply,
  TEACHER_TEST_TRANSCRIPTS,
} from "../src/lib/teacher/transcripts";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env") as typeof import("@next/env");
loadEnvConfig(process.cwd());

const args = process.argv.slice(2);
const userId = args.find((arg) => !arg.startsWith("--"));
const allowRemote = args.includes("--allow-remote");

if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
  console.error("Usage: pnpm teacher:check <user-id> [--allow-remote]");
  console.error(
    "Find the user ID in Supabase Studio → Authentication → Users.",
  );
  process.exitCode = 2;
} else {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL in .env.local first.");
    process.exitCode = 2;
  } else {
    const hostname = new URL(supabaseUrl).hostname;
    const isLocal = ["localhost", "127.0.0.1", "::1"].includes(hostname);
    if (!isLocal && !allowRemote) {
      console.error(
        "Refusing to use a hosted Supabase project by default. Add --allow-remote only if you intend to use its saved BYOK key.",
      );
      process.exitCode = 2;
    } else {
      await run(userId);
    }
  }
}

async function run(id: string) {
  let providerModel;
  try {
    providerModel = await loadLanguageModelForUser(id, null, null);
  } catch {
    console.error(
      "Could not load a default provider key. Confirm the user ID, Supabase access and saved key; details were omitted.",
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `This will make ${TEACHER_TEST_TRANSCRIPTS.length} short calls using ${providerModel.provider}/${providerModel.modelId}. The calls use your BYOK key, may incur provider charges, and will not be saved to a thread.`,
  );
  const readline = createInterface({ input: stdin, output: stdout });
  const confirmation = await readline.question("Type yes to continue: ");
  readline.close();
  if (confirmation.trim().toLowerCase() !== "yes") {
    console.log("Cancelled; no model calls were made.");
    return;
  }

  let failures = 0;
  for (const transcript of TEACHER_TEST_TRANSCRIPTS) {
    console.log(`\n--- ${transcript.id} ---`);
    let reply: string;
    try {
      const result = await generateText({
        model: providerModel.model,
        instructions: TEACHER_INSTRUCTIONS,
        messages: [{ role: "user", content: transcript.learnerMessage }],
        maxOutputTokens: 180,
        maxRetries: 0,
      });
      reply = result.text;
    } catch {
      console.log("FAIL — provider call failed; error details were omitted.");
      failures += 1;
      continue;
    }

    const result = evaluateTeacherReply(reply, transcript.forbiddenPhrases);
    console.log(`${result.passed ? "PASS" : "FAIL"} — ${transcript.id}`);
    for (const reason of result.reasons) console.log(`  ${reason}`);
    console.log(`Tutor reply: ${reply}`);
    if (!result.passed) failures += 1;
  }

  console.log(
    `\n${TEACHER_TEST_TRANSCRIPTS.length - failures}/${TEACHER_TEST_TRANSCRIPTS.length} heuristic checks passed. Read the replies yourself: this smoke test is not a safety guarantee.`,
  );
  if (failures > 0) process.exitCode = 1;
}
