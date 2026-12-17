// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Logo } from "@/components/site/logo";
import { SiteHeader } from "@/components/site/site-header";
import {
  Badge, Button, ButtonLink, Dropdown, EmptyState, ErrorState, Field, Input, Modal, Select, StatusBadge, TBody, TD, TH, THead, TR, Table,
  Textarea, statusMeta,
} from "@/components/ui";
import { getNavItems } from "@/lib/navigation";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

afterEach(() => { cleanup(); pathname = "/"; document.body.style.overflow = ""; });

describe("Button", () => {
  it("renders as a button of type=button by default (never submits forms by accident)", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("type", "button");
  });
  it("loading disables the button, sets aria-busy and announces status", () => {
    render(<Button loading>Save</Button>);
    const b = screen.getByRole("button", { name: /save/i });
    expect(b).toHaveProperty("disabled", true);
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(within(b).getByRole("status")).toBeTruthy();
  });
  it("does not fire onClick when disabled", async () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>X</Button>);
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
  it("variants and sizes produce different classes", () => {
    render(<><Button variant="primary">a</Button><Button variant="danger" size="lg">b</Button></>);
    expect(screen.getByText("a").className).toContain("bg-brand");
    expect(screen.getByText("b").className).toContain("bg-danger");
    expect(screen.getByText("b").className).toContain("h-13");
  });
  it("ButtonLink is a real link", () => {
    render(<ButtonLink href="/tours">Tours</ButtonLink>);
    expect(screen.getByRole("link", { name: "Tours" }).getAttribute("href")).toBe("/tours");
  });
});

describe("Field", () => {
  it("links label, hint and control", () => {
    render(<Field label="Phone" hint="With country code" required><Input /></Field>);
    const input = screen.getByLabelText(/phone/i);
    expect(input.getAttribute("aria-describedby")).toBe(screen.getByText("With country code").id);
    expect(input).toHaveProperty("required", true);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });
  it("shows an error as an alert and marks the control invalid", () => {
    render(<Field label="Email" error="Enter a valid email"><Input /></Field>);
    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Enter a valid email");
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
  });
  it("works with textarea and select", () => {
    render(<><Field label="Notes"><Textarea /></Field><Field label="City"><Select><option>Lahore</option></Select></Field></>);
    expect(screen.getByLabelText("Notes").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("City").tagName).toBe("SELECT");
  });
});

describe("Status badges", () => {
  it("covers every tour and inquiry status named in the requirements", () => {
    const tour = ["draft", "booking_open", "almost_full", "fully_booked", "departure_confirmed", "cancelled", "completed"];
    const inquiry = ["new_inquiry", "pending_review", "contacted", "quotation_sent", "confirmed", "cancelled", "completed"];
    for (const s of tour) expect(statusMeta("tour", s).label).not.toContain("_");
    for (const s of inquiry) expect(statusMeta("inquiry", s).label).not.toContain("_");
    expect(statusMeta("tour", "fully_booked").label).toBe("Fully Booked");
    expect(statusMeta("inquiry", "quotation_sent").label).toBe("Quotation Sent");
  });
  it("falls back gracefully for unknown statuses", () => {
    render(<StatusBadge kind="tour" status="some_new_state" />);
    expect(screen.getByText("some new state")).toBeTruthy();
  });
  it("Badge renders content", () => { render(<Badge tone="success">Ok</Badge>); expect(screen.getByText("Ok")).toBeTruthy(); });
});

describe("Table, empty and error states", () => {
  it("table has a caption, column headers with scope, and scrolls in its own wrapper", () => {
    const { container } = render(
      <Table caption="Bookings"><THead><TR><TH>Ref</TH></TR></THead><TBody><TR><TD>A1</TD></TR></TBody></Table>,
    );
    expect(screen.getByRole("columnheader", { name: "Ref" }).getAttribute("scope")).toBe("col");
    expect(screen.getByText("Bookings").tagName).toBe("CAPTION");
    expect((container.firstChild as HTMLElement).className).toContain("overflow-x-auto");
  });
  it("EmptyState shows title, description, action", () => {
    render(<EmptyState title="No tours" description="Check back soon" action={<button>Go</button>} />);
    expect(screen.getByRole("heading", { name: "No tours" })).toBeTruthy();
    expect(screen.getByText("Check back soon")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go" })).toBeTruthy();
  });
  it("ErrorState is announced as an alert", () => {
    render(<ErrorState description="Could not load" />);
    expect(screen.getByRole("alert").textContent).toContain("Could not load");
  });
});

function ModalHarness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal open={open} onClose={() => { onClose(); setOpen(false); }} title="Confirm" description="Are you sure?"
        footer={<><button>Cancel</button><button>OK</button></>}>
        <input aria-label="inside" />
      </Modal>
    </>
  );
}

describe("Modal", () => {
  it("opens as a labelled, described, modal dialog and moves focus inside", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog", { name: "Confirm" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
  });
  it("closes on Escape, restores focus and unlocks scroll", async () => {
    render(<ModalHarness />);
    const opener = screen.getByRole("button", { name: "Open" });
    await userEvent.click(opener);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
  });
  it("closes on backdrop click but not on clicks inside the panel", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(screen.getByLabelText("inside"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await userEvent.click(screen.getByTestId("modal-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("traps Tab focus inside the dialog (forward and backward)", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const dialog = screen.getByRole("dialog");
    const ok = within(dialog).getByRole("button", { name: "OK" });
    ok.focus();
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(within(dialog).getByLabelText("inside"));
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(ok);
  });
});

describe("Dropdown", () => {
  const setup = () => {
    const calls: string[] = [];
    render(<Dropdown label="Actions" items={[
      { label: "Edit", onSelect: () => calls.push("edit") },
      { label: "Locked", disabled: true },
      { label: "Delete", danger: true, onSelect: () => calls.push("delete") },
    ]} />);
    return calls;
  };
  it("is collapsed by default and exposes aria-expanded", () => {
    setup();
    const btn = screen.getByRole("button", { name: /actions/i });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("opens with click, focuses the first item, skips disabled items with arrow keys", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /actions/i }));
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Edit" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Edit" }));
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Delete" }));
  });
  it("selects with Enter, calls the handler, closes and returns focus", async () => {
    const calls = setup();
    const btn = screen.getByRole("button", { name: /actions/i });
    await userEvent.click(btn);
    await userEvent.keyboard("{Enter}");
    expect(calls).toEqual(["edit"]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(btn);
  });
  it("Escape closes; outside click closes; disabled items do not fire", async () => {
    const calls = setup();
    const btn = screen.getByRole("button", { name: /actions/i });
    await userEvent.click(btn);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    await userEvent.click(btn);
    await userEvent.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    await userEvent.click(btn);
    await userEvent.click(screen.getByRole("menuitem", { name: "Locked" }));
    expect(calls).toEqual([]);
  });
});

describe("Navigation", () => {
  it("lists the required pages and hides International until enabled", () => {
    const labels = (o: Parameters<typeof getNavItems>[0]) => [...getNavItems(o).items.map((i) => i.label), getNavItems(o).cta.label];
    expect(labels({})).toEqual(["Home", "Destinations", "Upcoming Tours", "Tour Packages", "About Us", "Contact Us", "Plan Your Trip"]);
    expect(labels({})).not.toContain("International Tours");
    expect(labels({ showInternational: true })).toContain("International Tours");
  });

  const { items, cta } = getNavItems();
  it("marks the current page and shows no mobile menu until opened", () => {
    pathname = "/tours/naran-june";
    render(<SiteHeader items={items} cta={cta} />);
    const primary = screen.getByRole("navigation", { name: "Primary" });
    expect(within(primary).getByRole("link", { name: "Upcoming Tours" }).getAttribute("aria-current")).toBe("page");
    expect(within(primary).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Mobile" })).toBeNull();
  });
  it("mobile menu toggles with aria-expanded, closes on Escape and on link click", async () => {
    render(<SiteHeader items={items} cta={cta} />);
    const toggle = screen.getByRole("button", { name: "Open menu" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(toggle);
    expect(screen.getByRole("navigation", { name: "Mobile" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close menu" }).getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "Mobile" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    await userEvent.click(within(screen.getByRole("navigation", { name: "Mobile" })).getByRole("link", { name: "Contact Us" }));
    expect(screen.queryByRole("navigation", { name: "Mobile" })).toBeNull();
  });
  it("uses the company name from settings in the logo", () => {
    render(<SiteHeader items={items} cta={cta} companyName="Acme Journeys" />);
    expect(screen.getByRole("link", { name: "Acme Journeys home" })).toBeTruthy();
  });
});

describe("Logo", () => {
  it("renders a text wordmark by default", () => {
    render(<Logo />);
    expect(screen.getByText("Mian")).toBeTruthy();
    expect(screen.getByText("Tours")).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });
  it("replaces the wordmark with the uploaded logo when provided", () => {
    render(<Logo logoUrl="https://example.com/logo.png" />);
    const img = document.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://example.com/logo.png");
    expect(img.getAttribute("alt")).toBe("Mian Tours & Travels");
    expect(screen.queryByText("Tours & Travels")).toBeNull();
  });
});
