"use server";

import { revalidatePath } from "next/cache";
import { getCurrentMember, isOperations } from "@/lib/auth";
import {
  runActivation,
  type ActivationRunResult,
} from "@/lib/eten/manual-activation";

export type ActivateResult =
  | ({ ok: true } & ActivationRunResult)
  | { ok: false; error: string };

/**
 * Activate never-activated accounts by hand (operations only). Pass
 * memberIds for specific people, or next: true for the next chunk of all
 * never-activated accounts (the button calls again until none are left).
 */
export async function activateAccounts(input: {
  memberIds?: string[];
  next?: boolean;
}): Promise<ActivateResult> {
  if (!(await isOperations())) {
    return { ok: false, error: "You don't have permission to do this." };
  }
  const me = await getCurrentMember();
  if (!me) return { ok: false, error: "Please sign in again." };

  const result = await runActivation({
    actorId: me.id,
    memberIds: input.memberIds,
    next: input.next,
  });
  revalidatePath("/admin/members");
  revalidatePath("/admin/member-details");
  revalidatePath("/admin/overview");
  for (const id of input.memberIds ?? []) {
    revalidatePath(`/admin/members/${id}`);
  }
  return { ok: true, ...result };
}
