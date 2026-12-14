"use server";

import { revalidatePath } from "next/cache";
import { getCrmSession } from "@/lib/crm/session";
import {
  runActivation,
  type ActivationRunResult,
} from "@/lib/eten/manual-activation";

export type ActivateResult =
  | ({ ok: true } & ActivationRunResult)
  | { ok: false; error: string };

/**
 * Activate never-activated accounts by hand from the CRM. Operations staff
 * only, like the activation emails. Same behaviour as the admin console.
 */
export async function activateAccountsFromCrm(input: {
  memberIds?: string[];
  next?: boolean;
}): Promise<ActivateResult> {
  const session = await getCrmSession();
  if (!session?.roles.includes("operations")) {
    return {
      ok: false,
      error: "Only operations staff can activate accounts.",
    };
  }
  const result = await runActivation({
    actorId: session.member.id,
    memberIds: input.memberIds,
    next: input.next,
  });
  revalidatePath("/crm/activation");
  revalidatePath("/crm/contacts", "layout");
  return { ok: true, ...result };
}
