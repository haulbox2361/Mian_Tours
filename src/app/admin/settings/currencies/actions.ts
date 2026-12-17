"use server";
import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin/guard";
import { addCurrency, addExchangeRate, setCurrencyActive } from "@/server/admin/money-places-admin";
import { parseForm } from "../../_action-helpers";
import { currencyFields, rateFields } from "./fields";

export async function addCurrencyAction(fd: FormData) {
  return adminAction(async (a) => { await addCurrency(a, parseForm(fd, currencyFields)); return { message: "Currency added." }; });
}
export async function addRateAction(fd: FormData) {
  return adminAction(async (a) => { await addExchangeRate(a, parseForm(fd, rateFields([]))); revalidatePath("/", "layout"); return { message: "Rate saved." }; });
}
export async function setCurrencyActiveAction(code: string, active: boolean) {
  return adminAction((a) => setCurrencyActive(a, code, active));
}
