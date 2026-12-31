import * as dbSchema from "@agency-saas/db";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { db } from "./database";
import { deliverAuthOtpEmail } from "./auth-email-delivery";
import {
  AUTH_RATE_LIMIT_MESSAGE,
  authRateLimitKey,
  authRateLimitStorage,
  consumeAuthRateLimit,
  isAuthRateLimitedPath,
  normalizeAuthEmail,
} from "./auth-rate-limit";
import {
  resolveTrustedClientIp,
  trustCloudflareConnectingIp,
  trustedProxyAddresses,
} from "./client-ip";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const authSchema = {
  users: dbSchema.users,
  auth_sessions: dbSchema.authSessions,
  auth_accounts: dbSchema.authAccounts,
  auth_verifications: dbSchema.authVerifications,
};

export const auth = betterAuth({
  appName: "WebProbe",
  baseURL: requiredEnv("BETTER_AUTH_URL"),
  secret: requiredEnv("BETTER_AUTH_SECRET"),
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
  }),
  user: {
    modelName: "users",
    fields: { name: "displayName" },
  },
  session: {
    modelName: "auth_sessions",
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  account: { modelName: "auth_accounts" },
  verification: {
    modelName: "auth_verifications",
    storeIdentifier: "hashed",
  },
  advanced: {
    database: { generateId: "uuid" },
    ipAddress: {
      ipAddressHeaders: trustCloudflareConnectingIp()
        ? ["cf-connecting-ip"]
        : ["x-forwarded-for", "x-real-ip"],
      trustedProxies: trustedProxyAddresses(),
    },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customStorage: authRateLimitStorage,
    customRules: {
      "/email-otp/send-verification-otp": { window: 900, max: 5 },
      "/sign-in/email-otp": { window: 900, max: 5 },
      "/sign-in/email": { window: 900, max: 5 },
      "/sign-up/email": { window: 900, max: 5 },
      "/request-password-reset": { window: 900, max: 5 },
      "/forget-password": { window: 900, max: 5 },
      "/email-otp/request-password-reset": { window: 900, max: 5 },
      "/send-verification-email": { window: 900, max: 5 },
      "/email-otp/verify-email": { window: 900, max: 5 },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (
        ctx.path === "/email-otp/send-verification-otp" ||
        ctx.path === "/sign-in/email-otp"
      ) {
        const email = ctx.body?.email;
        if (typeof email === "string") {
          ctx.body.email = email.trim().toLowerCase();
        }
      }

      if (!isAuthRateLimitedPath(ctx.path)) {
        return;
      }

      const headers = ctx.headers ?? ctx.request?.headers;
      const ip =
        (headers ? resolveTrustedClientIp(headers) : null) ?? "unknown";
      const email = normalizeAuthEmail(ctx.body?.email);
      const decision = await consumeAuthRateLimit(
        authRateLimitKey(ctx.path, ip, email),
      );
      if (!decision.allowed) {
        throw new APIError("TOO_MANY_REQUESTS", {
          message: AUTH_RATE_LIMIT_MESSAGE,
        });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const email = user.email.trim().toLowerCase();
          const fallbackName = "Utilisateur";
          const name = user.name?.trim() || fallbackName;

          return {
            data: {
              ...user,
              email,
              name,
            },
          };
        },
      },
    },
  },
  telemetry: { enabled: false },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      storeOTP: "hashed",
      resendStrategy: "rotate",
      async sendVerificationOTP({ email, otp, type }, ctx) {
        await deliverAuthOtpEmail({ email, otp, type }, ctx);
      },
    }),
  ],
});
