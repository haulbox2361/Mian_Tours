/* Removes every record flagged is_sample. Refuses if a real booking references sample data. */
import { config } from "dotenv";
import postgres from "postgres";
config({ path: ".env.local" });
config();
const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });

async function main() {
  await sql.begin(async (tx) => {
    const [{ n }] = await tx`select count(*)::int as n from scheduled_tour_bookings b join scheduled_tours t on t.id = b.scheduled_tour_id where t.is_sample`;
    if (n > 0) throw new Error(`Refusing to purge: ${n} booking(s) reference sample tours. Cancel or reassign them first.`);
    // Children first; ON DELETE CASCADE covers rates, images, itineraries, room types.
    await tx`delete from scheduled_tours where is_sample`;
    await tx`delete from tour_packages where is_sample`;
    await tx`delete from hotels where is_sample`;
    await tx`delete from vehicles where is_sample`;
    await tx`delete from services where is_sample`;
    await tx`delete from activities where is_sample`;
    await tx`delete from pricing_adjustments where is_sample`;
    await tx`delete from seasons where is_sample`;
    await tx`delete from testimonials where is_sample`;
    await tx`delete from faqs where is_sample`;
    await tx`delete from website_content where is_sample`;
    await tx`delete from destinations where is_sample`;
  });
  console.log("Sample records purged.");
  await sql.end();
}
main().catch(async (e) => { console.error(e.message); await sql.end(); process.exit(1); });
