import { defineApp } from "convex/server";
import { v } from "convex/values";

export default defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    BOARD_TIMEZONE: v.optional(v.string()),
    AUTOMATION_ENABLED: v.optional(v.string()),
    N8N_EVENTS_URL: v.optional(v.string()),
    OUTBOUND_KEY_ID: v.optional(v.string()),
    OUTBOUND_HMAC_KEY: v.optional(v.string()),
    INBOUND_KEY_ID: v.optional(v.string()),
    INBOUND_HMAC_KEY: v.optional(v.string()),
    EMAIL_ENABLED: v.optional(v.string()),
    GMAIL_USER: v.optional(v.string()),
    GMAIL_APP_PASSWORD: v.optional(v.string()),
    CLERK_SECRET_KEY: v.optional(v.string()),
    APP_URL: v.optional(v.string()),
    ADMIN_BOOTSTRAP_ENABLED: v.optional(v.string()),
    ADMIN_BOOTSTRAP_IDENTITY: v.optional(v.string()),
  },
});
