"use server";
import { AppError } from "@/lib/errors";
import { formToRaw } from "@/lib/admin-form";
import { adminAction } from "@/server/admin/guard";
import { createAdjustment, createSeason, deleteAdjustment, deleteSeason, setAdjustmentActive, setSeasonActive, updateAdjustment, updateSeason } from "@/server/admin/pricing-rules";
import { SEASON_FIELDS, ruleFields } from "./fields";

const RULE_PARSE = ruleFields({ currencies: [], seasons: [] });

function parseOrThrow(fd: FormData, fields: Parameters<typeof formToRaw>[1]) {
  const { raw, errors } = formToRaw(fd, fields);
  if (Object.keys(errors).length) throw new AppError("Please check the highlighted fields.", "VALIDATION", errors);
  return raw;
}

export async function saveRuleAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseOrThrow(fd, RULE_PARSE);
    if (id) await updateAdjustment(actor, id, raw); else await createAdjustment(actor, raw);
    return { redirectTo: "/admin/pricing", message: "Pricing rule saved." };
  });
}
export async function toggleRuleAction(id: string, active: boolean) { return adminAction((actor) => setAdjustmentActive(actor, id, active).then(() => undefined)); }
export async function deleteRuleAction(id: string) { return adminAction((actor) => deleteAdjustment(actor, id)); }

export async function saveSeasonAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseOrThrow(fd, SEASON_FIELDS);
    if (id) await updateSeason(actor, id, raw); else await createSeason(actor, raw);
    return { redirectTo: "/admin/pricing", message: "Season saved." };
  });
}
export async function toggleSeasonAction(id: string, active: boolean) { return adminAction((actor) => setSeasonActive(actor, id, active).then(() => undefined)); }
export async function deleteSeasonAction(id: string) { return adminAction((actor) => deleteSeason(actor, id)); }
