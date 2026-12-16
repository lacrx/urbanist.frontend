// Runs scripts/design-gate.sh when a pi run is about to settle. If the gate
// fails (exit 2), its findings go back to the model and pi continues once.
// The Claude Code equivalent is the Stop hook in .claude/settings.json.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function (pi: ExtensionAPI) {
  // One continuation per user prompt, so a finding the agent cannot fix
  // ends in a reply rather than a loop. A continuation re-enters agent_start,
  // so the flag resets only once pi has fully settled.
  let retried = false;
  pi.on("agent_settled", async () => {
    retried = false;
  });

  pi.on("agent_before_settle", async (event, ctx) => {
    if (retried) return;
    // An errored or cut-off run is not the agent claiming to be done.
    if (event.outcome !== "completed") return;
    const script = join(ctx.cwd, "scripts", "design-gate.sh");
    if (!existsSync(script)) return;

    const run = spawnSync(script, { cwd: ctx.cwd, encoding: "utf8", timeout: 60_000 });
    if (run.status !== 2) return;

    retried = true;
    return {
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType: "design-gate",
          content: run.stderr.trim(),
          display: true,
        },
      ],
      continue: true,
    };
  });
}
