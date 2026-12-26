import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/auth.config";

const credentialsSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    async jwt(args) {
      const token = authConfig.callbacks.jwt(args);
      if (args.trigger === "update" && typeof token.id === "string") {
        const user = await prisma.user.findUnique({ where: { id: token.id }, select: { mustChangePassword: true } });
        token.mustChangePassword = user?.mustChangePassword ?? true;
      }
      return token;
    },
  },
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { username, password } = parsed.data;

        const loginId = username.trim().toUpperCase();
        const byLogisticsId = /^ANL\d{4,8}$/.test(loginId);
        const user = await prisma.user.findUnique({ where: byLogisticsId ? { portalLoginId: loginId } : { email: username },
          include: { tenant: true, customer: { select: { isActive: true, managedOperations: true, logisticsId: true } } } });
        if (!user || !user.isActive) return null;
        if (byLogisticsId && (user.role !== "CUSTOMER" || !user.customer?.isActive || user.customer.logisticsId !== loginId)) return null;

        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
          canManageCourierCosts: user.canManageCourierCosts,
          tenantId: user.tenantId,
          // Staff belonging to an INTERNAL-type tenant manage every tenant's
          // data from one login; CLIENT-tenant users stay scoped to just
          // their own tenant (see requireTenantSession in src/lib/tenant.ts).
          tenantType: user.tenant?.type ?? null,
          // Set only for role=CUSTOMER users (self-service portal accounts,
          // see src/lib/actions/customer-signup.ts) — scopes their view to
          // just their own Customer's orders (src/lib/customer-session.ts),
          // never the whole tenant's.
          customerId: user.customerId,
          isBusinessOwner: user.isBusinessOwner,
        };
      },
    }),
  ],
});
