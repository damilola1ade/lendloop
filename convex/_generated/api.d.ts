/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as automation from "../automation.js";
import type * as crons from "../crons.js";
import type * as email from "../email.js";
import type * as emailJobs from "../emailJobs.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_loans from "../lib/loans.js";
import type * as loans from "../loans.js";
import type * as maintenance from "../maintenance.js";
import type * as notifications from "../notifications.js";
import type * as projections from "../projections.js";
import type * as tools from "../tools.js";
import type * as viewer from "../viewer.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  automation: typeof automation;
  crons: typeof crons;
  email: typeof email;
  emailJobs: typeof emailJobs;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/loans": typeof lib_loans;
  loans: typeof loans;
  maintenance: typeof maintenance;
  notifications: typeof notifications;
  projections: typeof projections;
  tools: typeof tools;
  viewer: typeof viewer;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
