export type NavItem = { label: string; href: string };

/** Primary navigation. "Plan Your Trip" is rendered as the header call-to-action button. */
export function getNavItems(opts: { showInternational?: boolean } = {}): { items: NavItem[]; cta: NavItem } {
  const items: NavItem[] = [
    { label: "Home", href: "/" },
    { label: "Destinations", href: "/destinations" },
    { label: "Upcoming Tours", href: "/tours" },
    { label: "Tour Packages", href: "/packages" },
  ];
  // International tours only appear once a Super Admin enables them.
  if (opts.showInternational) items.push({ label: "International Tours", href: "/international" });
  items.push({ label: "About Us", href: "/about" }, { label: "Contact Us", href: "/contact" });
  return { items, cta: { label: "Plan Your Trip", href: "/plan-your-trip" } };
}
