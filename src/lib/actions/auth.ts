"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { prisma } from "@/lib/prisma";

export type LoginState = { error?: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");
  const loginId = username.trim().toUpperCase();
  const byLogisticsId = /^ANL\d{4,8}$/.test(loginId);
  const account = await prisma.user.findUnique({
    where: byLogisticsId ? { portalLoginId: loginId } : { email: username },
    select: { role: true, mustChangePassword: true },
  });
  const redirectTo = account?.mustChangePassword
    ? "/change-password"
    : account?.role === "CUSTOMER" ? "/portal" : "/dashboard";

  try {
    await signIn("credentials", {
      username,
      password,
      redirectTo,
    });
    return {};
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: "Invalid username or password" };
    }
    throw err;
  }
}
