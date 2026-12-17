/* Development seed. Safe to re-run. Everything flagged is_sample = true can be removed with `npm run db:purge-samples`. */
import { config } from "dotenv";
import { eq, sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { ROLE_KEYS, ROLE_PERMISSIONS } from "../../lib/permissions";
import * as s from "../schema";

config({ path: ".env.local" });
config();

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = postgres(url, { max: 1, prepare: false });
const db = drizzle(client, { schema: s });

async function seedReference() {
  await db.insert(s.currencies).values([
    { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", decimalPlaces: 2, isActive: true },
    { code: "USD", name: "US Dollar", symbol: "$", decimalPlaces: 2 },
    { code: "AED", name: "UAE Dirham", symbol: "AED", decimalPlaces: 2 },
    { code: "SAR", name: "Saudi Riyal", symbol: "SAR", decimalPlaces: 2 },
    { code: "TRY", name: "Turkish Lira", symbol: "TRY", decimalPlaces: 2 },
    { code: "GBP", name: "Pound Sterling", symbol: "£", decimalPlaces: 2 },
    { code: "EUR", name: "Euro", symbol: "€", decimalPlaces: 2 },
  ]).onConflictDoNothing();

  await db.insert(s.companySettings).values({ id: 1 }).onConflictDoNothing();

  await db.insert(s.featureFlags).values([
    { key: "international_enabled", enabled: false, description: "Show international tours, destinations and currencies on the public site." },
    { key: "show_sample_data", enabled: true, description: "Show records flagged is_sample on the public site (turn OFF before launch)." },
  ]).onConflictDoNothing();

  await db.insert(s.adminRoles).values([
    { key: "super_admin", name: "Super Admin", description: "Complete access", permissions: ROLE_PERMISSIONS.super_admin },
    { key: "manager", name: "Manager", description: "Manage tours, hotels, destinations and bookings", permissions: ROLE_PERMISSIONS.manager },
    { key: "booking_staff", name: "Booking Staff", description: "Manage assigned inquiries and booking operations", permissions: ROLE_PERMISSIONS.booking_staff },
  ]).onConflictDoNothing();
  // Keep permissions in sync with code on re-seed.
  for (const key of ROLE_KEYS) {
    await db.update(s.adminRoles).set({ permissions: ROLE_PERMISSIONS[key] }).where(eq(s.adminRoles.key, key));
  }

  await db.insert(s.countries).values({
    isoCode: "PK", name: "Pakistan", defaultCurrency: "PKR", isInternational: false, isEnabled: true,
  }).onConflictDoNothing();
  const [pk] = await db.select().from(s.countries).where(eq(s.countries.isoCode, "PK"));

  const regionRows = [
    { name: "Punjab", slug: "punjab", kind: "province" },
    { name: "Khyber Pakhtunkhwa", slug: "khyber-pakhtunkhwa", kind: "province" },
    { name: "Gilgit-Baltistan", slug: "gilgit-baltistan", kind: "territory" },
    { name: "Azad Jammu & Kashmir", slug: "azad-jammu-kashmir", kind: "territory" },
    { name: "Islamabad Capital Territory", slug: "islamabad-capital-territory", kind: "territory" },
    { name: "Sindh", slug: "sindh", kind: "province" },
  ];
  await db.insert(s.regions).values(regionRows.map((r) => ({ ...r, countryId: pk.id }))).onConflictDoNothing();
  const regs = await db.select().from(s.regions).where(eq(s.regions.countryId, pk.id));
  const reg = (slug: string) => regs.find((r) => r.slug === slug)!.id;

  const cityRows = [
    { name: "Lahore", slug: "lahore", region: "punjab", dep: true },
    { name: "Islamabad", slug: "islamabad", region: "islamabad-capital-territory", dep: true },
    { name: "Rawalpindi", slug: "rawalpindi", region: "punjab", dep: true },
    { name: "Faisalabad", slug: "faisalabad", region: "punjab", dep: true },
    { name: "Peshawar", slug: "peshawar", region: "khyber-pakhtunkhwa", dep: true },
    { name: "Karachi", slug: "karachi", region: "sindh", dep: true },
    { name: "Murree", slug: "murree", region: "punjab", dep: false },
    { name: "Naran", slug: "naran", region: "khyber-pakhtunkhwa", dep: false },
    { name: "Mingora", slug: "mingora", region: "khyber-pakhtunkhwa", dep: false },
    { name: "Skardu", slug: "skardu", region: "gilgit-baltistan", dep: false },
    { name: "Karimabad", slug: "karimabad", region: "gilgit-baltistan", dep: false },
    { name: "Muzaffarabad", slug: "muzaffarabad", region: "azad-jammu-kashmir", dep: false },
  ];
  await db.insert(s.cities).values(
    cityRows.map((c) => ({ regionId: reg(c.region), name: c.name, slug: c.slug, isDepartureCity: c.dep })),
  ).onConflictDoNothing();

  return { pkId: pk.id, reg };
}

const DESTS = [
  { slug: "murree", name: "Murree", region: "punjab", city: "murree", season: "Year-round; snowfall is possible in winter", summary: "A popular hill station in the Pir Panjal foothills, close to Islamabad.", attractions: ["Mall Road", "Patriata (New Murree)", "Pindi Point"] },
  { slug: "naran", name: "Naran", region: "khyber-pakhtunkhwa", city: "naran", season: "Generally summer (roads to higher areas open seasonally)", summary: "A mountain town in the Kaghan Valley and a base for alpine lakes.", attractions: ["Lake Saiful Muluk", "Lalazar", "Babusar Top (seasonal)"] },
  { slug: "kaghan", name: "Kaghan", region: "khyber-pakhtunkhwa", city: null, season: "Generally summer", summary: "A long green valley in Mansehra district, known for rivers, meadows and lakes.", attractions: ["Shogran", "Siri Paye", "Kunhar River"] },
  { slug: "hunza", name: "Hunza", region: "gilgit-baltistan", city: "karimabad", season: "Spring to autumn", summary: "A high valley in Gilgit-Baltistan with forts, orchards and Karakoram views.", attractions: ["Baltit Fort", "Attabad Lake", "Passu"] },
  { slug: "skardu", name: "Skardu", region: "gilgit-baltistan", city: "skardu", season: "Late spring to early autumn", summary: "A gateway to high Karakoram treks and the cold desert and lakes of Baltistan.", attractions: ["Shangrila Resort area", "Deosai National Park (seasonal)", "Sheosar Lake"] },
  { slug: "swat", name: "Swat", region: "khyber-pakhtunkhwa", city: "mingora", season: "Spring to autumn", summary: "A green valley in Khyber Pakhtunkhwa with rivers, forests and historic sites.", attractions: ["Malam Jabba", "Kalam", "Mahodand Lake"] },
  { slug: "neelum-valley", name: "Neelum Valley", region: "azad-jammu-kashmir", city: "muzaffarabad", season: "Spring to autumn", summary: "A river valley in Azad Jammu & Kashmir with forested slopes and small villages.", attractions: ["Keran", "Sharda", "Arang Kel"] },
];

async function seedSamples(pkId: string, reg: (slug: string) => string) {
  const [{ n }] = await db.select({ n: dsql<number>`count(*)::int` }).from(s.destinations).where(eq(s.destinations.isSample, true));
  if (n > 0) { console.log("Sample data already present, skipping."); return; }

  const cityRows = await db.select().from(s.cities);
  const cityId = (slug: string) => cityRows.find((c) => c.slug === slug)?.id ?? null;

  const destRows = await db.insert(s.destinations).values(DESTS.map((d, i) => ({
    slug: d.slug, name: d.name, countryId: pkId, regionId: reg(d.region), cityId: d.city ? cityId(d.city) : null,
    summary: d.summary, description: `[SAMPLE] ${d.summary} Replace this text from the admin dashboard.`,
    attractions: d.attractions, bestSeason: d.season,
    travelInfo: "[SAMPLE] Road and weather conditions change seasonally. Confirm current conditions before travel.",
    isPublished: true, isFeatured: i < 4, sortOrder: i, isSample: true,
  }))).returning();
  const dest = (slug: string) => destRows.find((d) => d.slug === slug)!;

  const [summer] = await db.insert(s.seasons).values({
    name: "[SAMPLE] Summer Peak", startDate: "2027-06-01", endDate: "2027-08-31", priority: 10, isSample: true,
  }).returning();

  // One sample hotel + two room types per destination. Prices are placeholders for development only.
  for (const d of destRows) {
    const [hotel] = await db.insert(s.hotels).values({
      slug: `sample-hotel-${d.slug}`, name: `[SAMPLE] Hotel ${d.name}`, destinationId: d.id,
      category: "standard", starRating: 3, description: "Sample hotel for development.",
      amenities: ["Breakfast available", "Parking"], isSample: true,
    }).returning();
    const rooms = await db.insert(s.roomTypes).values([
      { hotelId: hotel.id, name: "Deluxe Double", maxOccupancy: 2, bedConfiguration: "1 double bed", isSample: true },
      { hotelId: hotel.id, name: "Family Room", maxOccupancy: 4, bedConfiguration: "2 double beds", isSample: true },
    ]).returning();
    await db.insert(s.roomRates).values(rooms.flatMap((r, i) => [
      { roomTypeId: r.id, seasonId: null, priceMinor: (i === 0 ? 1_000_000 : 1_800_000) },
      { roomTypeId: r.id, seasonId: summer.id, priceMinor: (i === 0 ? 1_400_000 : 2_400_000) },
    ]));
  }

  const vehicleDefs = [
    ["sedan", "Sedan", 4, 2], ["suv", "SUV", 6, 4], ["prado", "Toyota Prado", 6, 4],
    ["land-cruiser", "Land Cruiser", 6, 4], ["hiace", "Toyota Hiace", 12, 8],
    ["coaster", "Coaster", 22, 20], ["grand-cabin", "Grand Cabin", 12, 8], ["jeep-4x4", "4x4 Jeep", 5, 3],
  ] as const;
  const vTypeMap: Record<string, string> = { "land-cruiser": "land_cruiser", "grand-cabin": "grand_cabin", "jeep-4x4": "jeep_4x4" };
  const vRows = await db.insert(s.vehicles).values(vehicleDefs.map(([slug, name, pax, bags], i) => ({
    slug: `sample-${slug}`, name: `[SAMPLE] ${name}`, vehicleType: vTypeMap[slug] ?? slug,
    passengerCapacity: pax, luggageCapacity: bags, sortOrder: i, isSample: true,
  }))).returning();
  await db.insert(s.vehicleRates).values(vRows.map((v) =>
    v.slug === "sample-land-cruiser"
      ? { vehicleId: v.id, pricingModel: "custom_quote", priceMinor: null }
      : { vehicleId: v.id, pricingModel: "per_day", priceMinor: 1_500_000 + v.passengerCapacity * 100_000 },
  ));

  const svc = [
    ["breakfast", "Breakfast", "breakfast", "per_person", 80_000], ["lunch", "Lunch", "lunch", "per_person", 120_000],
    ["dinner", "Dinner", "dinner", "per_person", 150_000], ["guide", "Tour guide", "guide", "per_day", 500_000],
    ["sightseeing", "Local sightseeing", "sightseeing", "per_trip", 300_000], ["adventure", "Adventure activity", "adventure", "per_person", 250_000],
    ["airport-transfer", "Airport transfer", "airport_transfer", "per_trip", 400_000], ["bonfire", "Bonfire evening", "bonfire", "per_trip", 200_000],
  ] as const;
  const sRows = await db.insert(s.services).values(svc.map(([slug, name, category, unit], i) => ({
    slug: `sample-${slug}`, name: `[SAMPLE] ${name}`, category, pricingUnit: unit, sortOrder: i, isSample: true,
  }))).returning();
  await db.insert(s.serviceRates).values(sRows.map((r) => ({ serviceId: r.id, priceMinor: svc.find((x) => `sample-${x[0]}` === r.slug)![4] })));

  const pkgs = await db.insert(s.tourPackages).values([
    { slug: "sample-hunza-skardu-explorer", title: "[SAMPLE] Hunza & Skardu Explorer", summary: "Sample ready-made package.", durationDays: 8, durationNights: 7, startingPriceMinor: 12_500_000, isPublished: true, isFeatured: true, isSample: true, included: ["Accommodation (sample)", "Transport (sample)"], excluded: ["Personal expenses"] },
    { slug: "sample-naran-kaghan-escape", title: "[SAMPLE] Naran & Kaghan Escape", summary: "Sample ready-made package.", durationDays: 4, durationNights: 3, startingPriceMinor: 4_500_000, isPublished: true, isFeatured: true, isSample: true, included: ["Accommodation (sample)"], excluded: ["Personal expenses"] },
  ]).returning();
  await db.insert(s.tourPackageDestinations).values([
    { packageId: pkgs[0].id, destinationId: dest("hunza").id, position: 0 },
    { packageId: pkgs[0].id, destinationId: dest("skardu").id, position: 1 },
    { packageId: pkgs[1].id, destinationId: dest("naran").id, position: 0 },
    { packageId: pkgs[1].id, destinationId: dest("kaghan").id, position: 1 },
  ]);
  await db.insert(s.packageItineraryDays).values([
    { packageId: pkgs[1].id, dayNumber: 1, title: "Departure and arrival (suggested)", destinationId: dest("naran").id },
    { packageId: pkgs[1].id, dayNumber: 2, title: "Local sightseeing (suggested)", destinationId: dest("naran").id },
    { packageId: pkgs[1].id, dayNumber: 3, title: "Kaghan Valley day (suggested)", destinationId: dest("kaghan").id },
    { packageId: pkgs[1].id, dayNumber: 4, title: "Return (suggested)" },
  ]);

  const lahore = cityId("lahore")!, isb = cityId("islamabad")!;
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const tours = await db.insert(s.scheduledTours).values([
    { slug: "sample-naran-kaghan-june-2027", packageId: pkgs[1].id, title: "[SAMPLE] Naran & Kaghan Group Tour", destinationId: dest("naran").id, departureCityId: lahore, departureDate: inDays(40), returnDate: inDays(43), durationDays: 4, pricePerPersonMinor: 4_500_000, totalSeats: 20, status: "booking_open", isPublished: true, isFeatured: true, isSample: true, meetingPoint: "[SAMPLE] To be set by admin" },
    { slug: "sample-hunza-july-2027", title: "[SAMPLE] Hunza Group Tour", destinationId: dest("hunza").id, departureCityId: isb, departureDate: inDays(65), returnDate: inDays(72), durationDays: 8, pricePerPersonMinor: 12_500_000, totalSeats: 12, status: "booking_open", isPublished: true, isSample: true },
    { slug: "sample-swat-draft-2027", title: "[SAMPLE] Swat Draft Tour", destinationId: dest("swat").id, departureCityId: lahore, departureDate: inDays(90), returnDate: inDays(93), durationDays: 4, pricePerPersonMinor: 3_800_000, totalSeats: 16, status: "draft", isPublished: false, isSample: true },
  ]).returning();
  await db.insert(s.scheduledTourItineraryDays).values([
    { scheduledTourId: tours[0].id, dayNumber: 1, title: "Depart Lahore (suggested plan)" },
    { scheduledTourId: tours[0].id, dayNumber: 2, title: "Naran and lake visit (suggested plan)" },
  ]);

  await db.insert(s.testimonials).values({
    customerName: "[SAMPLE] Sample Customer", location: "Lahore", body: "[SAMPLE] Placeholder testimonial for development. Not a real review.", rating: 5, isPublished: true, isSample: true,
  });
  await db.insert(s.faqs).values([
    { question: "[SAMPLE] How do I reserve a seat?", answer: "[SAMPLE] Submit the reservation form; our team contacts you to confirm.", isPublished: true, isSample: true },
    { question: "[SAMPLE] Can I plan my own trip?", answer: "[SAMPLE] Yes, use Plan Your Trip and submit an inquiry for a quotation.", isPublished: true, isSample: true },
  ]);
  console.log("Sample data seeded.");
}


/** Idempotent top-up that also runs on databases seeded earlier (safe to re-run). */
async function seedSampleExtras() {
  const content = [
    { key: "why_choose_us", title: "Why choose us", body: null, data: { items: [
      { title: "[SAMPLE] Local knowledge", text: "Placeholder text. Describe what makes your trips different from the admin dashboard." },
      { title: "[SAMPLE] Flexible planning", text: "Placeholder text. Group departures or fully customised private tours." },
      { title: "[SAMPLE] Clear pricing", text: "Placeholder text. Explain how estimates and quotations work." },
      { title: "[SAMPLE] Real support", text: "Placeholder text. Explain how customers reach your team." },
    ] } },
    { key: "how_it_works", title: "How it works", body: null, data: { steps: [
      { title: "Choose your trip", text: "Pick an upcoming group tour or plan your own private journey." },
      { title: "Send your request", text: "Share your details. No account is needed." },
      { title: "We get in touch", text: "Our team contacts you to confirm availability and details." },
      { title: "Confirm and travel", text: "Once confirmed, you are set for your journey." },
    ] } },
  ];
  for (const c of content) {
    await db.insert(s.websiteContent).values({ ...c, isPublished: true, isSample: true })
      .onConflictDoUpdate({ target: s.websiteContent.key, set: { title: c.title, data: c.data }, setWhere: eq(s.websiteContent.isSample, true) });
  }
  const dests = await db.select().from(s.destinations).where(eq(s.destinations.isSample, true));
  const [{ n }] = await db.select({ n: dsql<number>`count(*)::int` }).from(s.activities).where(eq(s.activities.isSample, true));
  if (n === 0 && dests.length > 0) {
    await db.insert(s.activities).values(dests.flatMap((d, i) => [
      { destinationId: d.id, name: `[SAMPLE] Guided sightseeing in ${d.name}`, slug: `sample-sightseeing-${d.slug}`, isSample: true, sortOrder: 0 },
      { destinationId: d.id, name: `[SAMPLE] Scenic photography stop near ${d.name}`, slug: `sample-photo-${d.slug}`, isSample: true, sortOrder: 1, isAdventure: i % 2 === 0 },
    ]));
  }
}

/** Sample pricing rules so developers can see seasonal surcharges and discount codes working. No real rates or taxes are invented. */
async function seedSamplePricing() {
  const [{ n }] = await db.select({ n: dsql<number>`count(*)::int` }).from(s.pricingAdjustments).where(eq(s.pricingAdjustments.isSample, true));
  if (n > 0) return;
  const [summer] = await db.select().from(s.seasons).where(eq(s.seasons.name, "[SAMPLE] Summer Peak"));
  await db.insert(s.pricingAdjustments).values([
    { name: "[SAMPLE] Peak season surcharge", kind: "surcharge", calc: "percent", percentBp: 1000, appliesTo: ["accommodation", "transport"], seasonId: summer?.id ?? null, sortOrder: 0, isSample: true },
    { name: "[SAMPLE] Welcome discount", kind: "discount", calc: "percent", percentBp: 500, code: "SAMPLE5", sortOrder: 0, isSample: true },
  ]);
}

async function main() {
  const { pkId, reg } = await seedReference();
  if (process.argv.includes("--no-samples")) console.log("Reference data seeded (samples skipped).");
  else { await seedSamples(pkId, reg); await seedSampleExtras(); await seedSamplePricing(); }
  await client.end();
}
main().catch(async (e) => { console.error(e); await client.end(); process.exit(1); });
