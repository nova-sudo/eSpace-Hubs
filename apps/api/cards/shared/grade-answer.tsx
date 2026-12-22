/** "Seen" and "I disagree" on a manager's grade. */

import { useState } from "preact/hooks";
import { useAction } from "../lib/card.js";
import { callTool, tellAssistant } from "../lib/host.js";
import { ActionButton, Button, Footer, Saved, TextArea } from "../lib/ui.js";

export function GradeAnswer({ goal, onSaved }: { goal: { id: string; title: string }; onSaved?: () => void }) {
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState("");
  const save = async (disagree: boolean) => {
    await callTool("acknowledge_grade", { goal_id: goal.id, disagree, ...(disagree ? { note: note.trim() } : {}) });
    void tellAssistant(disagree ? `Disputed the grade on "${goal.title}": ${note.trim()}` : `Marked the grade on "${goal.title}" as seen.`);
    onSaved?.();
  };
  const seen = useAction(() => save(false));
  const dispute = useAction(() => save(true));
  if (dispute.done) return <Saved title="Your manager has been told you disagree" />;
  if (disputing) {
    return (
      <>
        <TextArea label="Why do you disagree?" hint="Your manager will see this." value={note} onChange={setNote} maxLength={2000} />
        <Footer>
          <ActionButton action={dispute} disabled={!note.trim()}>Send to manager</ActionButton>
          <Button kind="secondary" disabled={dispute.busy} onClick={() => setDisputing(false)}>Cancel</Button>
        </Footer>
      </>
    );
  }
  return (
    <Footer>
      <ActionButton action={seen} doneLabel="Seen">Mark seen</ActionButton>
      {!seen.done && <Button kind="secondary" disabled={seen.busy} onClick={() => setDisputing(true)}>I disagree</Button>}
    </Footer>
  );
}
