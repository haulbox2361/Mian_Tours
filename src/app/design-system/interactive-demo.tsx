"use client";

import { useState } from "react";
import { Button, Dropdown, Modal } from "@/components/ui";

export function InteractiveDemo() {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState("nothing yet");
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button onClick={() => setOpen(true)}>Open modal</Button>
      <Dropdown
        label="Actions"
        items={[
          { label: "Edit", onSelect: () => setLast("Edit") },
          { label: "Duplicate", onSelect: () => setLast("Duplicate") },
          { label: "Unpublish", onSelect: () => setLast("Unpublish") },
          { label: "Delete", danger: true, onSelect: () => setLast("Delete") },
        ]}
      />
      <span className="text-sm text-muted">Last menu action: {last}</span>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Confirm action"
        description="Modals trap focus, close with Escape, and return focus to the button that opened them."
        footer={<>
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={() => setOpen(false)}>Confirm</Button>
        </>}
      >
        <p className="text-sm text-muted">Example body content.</p>
      </Modal>
    </div>
  );
}
