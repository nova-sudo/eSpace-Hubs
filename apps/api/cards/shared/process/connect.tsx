/**
 * Connect your tools: choose them, sign in on the website, test them.
 * Passwords and tokens are only ever typed on the website, never in a chat.
 */

import { useEffect, useState } from "preact/hooks";
import type { ToolStatus } from "../../../src/modules/mcp/process-model.js";
import {
  ActionButton, Badge, Button, CheckRow, Footer, Message, Row, Rows,
  callTool, can, openLink, tellAssistant, useAction,
} from "../../lib/index.js";
import { Continue, type StepProps } from "./frame.js";

function ToolBadge({ tool: t }: { tool: ToolStatus }) {
  if (!t.connected) return <Badge>Not connected</Badge>;
  if (t.works === false) return <Badge tone="peach">Not working</Badge>;
  if (t.works) return <Badge tone="mint">Working</Badge>;
  return <Badge tone="sky">Connected</Badge>;
}

export function ChooseTools({ process, next }: StepProps) {
  const tools = process.connect!.tools;
  const [picked, setPicked] = useState(() => new Set(tools.filter((t) => t.chosen).map((t) => t.id)));
  const save = useAction(async () => {
    await callTool("update_process", { process: "connect", tools: [...picked] });
    await next();
  });
  return (
    <>
      <div>
        {tools.map((t) => (
          <CheckRow key={t.id} label={t.label} hint={t.gives} checked={picked.has(t.id)}
            onChange={(on) => setPicked((s) => {
              const n = new Set(s);
              if (on) n.add(t.id);
              else n.delete(t.id);
              return n;
            })} />
        ))}
      </div>
      <Footer>
        <ActionButton action={{ ...save, done: false }} disabled={picked.size === 0}>Continue</ActionButton>
      </Footer>
    </>
  );
}

export function SignIn({ process, next, stay }: StepProps) {
  const { tools, settingsUrl } = process.connect!;
  const chosen = tools.filter((t) => t.chosen);
  const open = useAction(() => openLink(settingsUrl));
  // Coming back from the website: look again without being asked.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") void stay().catch(() => {});
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [stay]);
  const missing = chosen.filter((t) => !t.connected);
  return (
    <>
      <Rows items={chosen} render={(t) => (
        <Row key={t.id} title={t.label} sub={t.account ? `Signed in as ${t.account}` : null} badge={<ToolBadge tool={t} />} />
      )} />
      {missing.length > 0 && <p class="sub">You sign in on the website, so your passwords and keys never go through this chat.</p>}
      <Footer>
        {missing.length > 0 && can.openLinks() && (
          <ActionButton action={{ ...open, done: false }}>{`Connect ${missing.map((t) => t.label).join(" and ")}`}</ActionButton>
        )}
        <Continue next={next} kind={missing.length > 0 ? "secondary" : "primary"}>
          {missing.length > 0 ? "I've connected them" : "Continue"}
        </Continue>
      </Footer>
      {missing.length > 0 && !can.openLinks() && <Message>{`Open ${settingsUrl} in your browser.`}</Message>}
    </>
  );
}

export function TestTools({ process, next, stay }: StepProps) {
  const { tools, settingsUrl } = process.connect!;
  const connected = tools.filter((t) => t.chosen && t.connected);
  const test = useAction(async () => {
    const out = await callTool<{ tools: Array<{ label: string; works: boolean }> }>("check_integrations");
    void tellAssistant(`Tested connections: ${out.tools.map((t) => `${t.label} ${t.works ? "works" : "doesn't work"}`).join(", ")}.`);
    await stay();
  });
  const broken = connected.filter((t) => t.works === false);
  const allWork = connected.length > 0 && connected.every((t) => t.works);
  if (connected.length === 0) return <p class="sub">Nothing is connected yet.</p>;
  return (
    <>
      <Rows items={connected} render={(t) => (
        <Row key={t.id} title={t.label} sub={t.problem ?? (t.account ? `Signed in as ${t.account}` : null)} badge={<ToolBadge tool={t} />} />
      )} />
      <Footer>
        {allWork ? <Continue next={next} /> : (
          <ActionButton action={{ ...test, done: false }}>{broken.length > 0 ? "Test again" : "Test the connections"}</ActionButton>
        )}
        {broken.length > 0 && can.openLinks() && (
          <Button kind="secondary" onClick={() => void openLink(settingsUrl)}>Fix on the website</Button>
        )}
      </Footer>
    </>
  );
}
