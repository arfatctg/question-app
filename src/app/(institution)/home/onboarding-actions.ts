"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

const DISMISSED_COOKIE = "qp.onboarding.dismissed";

export async function dismissOnboarding() {
  const store = await cookies();
  store.set(DISMISSED_COOKIE, "1", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 90,
  });
  revalidatePath("/home");
}
