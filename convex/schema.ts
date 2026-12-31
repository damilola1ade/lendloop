import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
export const category=v.union(v.literal('Power tools'),v.literal('Garden'),v.literal('Kitchen'),v.literal('Camping'),v.literal('Hand tools'),v.literal('Other'));
export const condition=v.union(v.literal('Like new'),v.literal('Good'),v.literal('Fair'));
export const status=v.union(...(['pending','approved','declined','cancelled','returned','expired'] as const).map(v.literal));
export const kind=v.union(...(['request.created','request.approved','request.declined','request.cancelled','request.expired','loan.returned'] as const).map(v.literal));
export const role=v.union(v.literal('user'),v.literal('admin'));
export default defineSchema({
 users:defineTable({identity:v.string(),alias:v.string(),avatar:v.number(),imageUrl:v.optional(v.string()),notificationsReadThrough:v.optional(v.number()),role,trusted:v.boolean()}).index('identity',['identity']).index('role',['role']),
 tools:defineTable({ownerId:v.id('users'),name:v.string(),search:v.string(),category,condition,description:v.string(),revision:v.number(),scheduleRevision:v.number(),active:v.boolean(),removedAt:v.optional(v.number())}).index('active',['active']).index('owner',['ownerId','active']).index('category',['active','category']).searchIndex('search',{searchField:'search',filterFields:['active','category']}),
 loans:defineTable({toolId:v.id('tools'),lenderId:v.id('users'),borrowerId:v.id('users'),title:v.string(),category,start:v.string(),end:v.string(),status,reason:v.optional(v.string()),revision:v.number(),updatedAt:v.number(),returnedAt:v.optional(v.number())}).index('tool',['toolId','status','start']).index('borrower',['borrowerId','status']).index('lender',['lenderId','status']).index('due',['status','end']).index('start',['status','start']),
 reservations:defineTable({toolId:v.id('tools'),day:v.string(),loanId:v.id('loans')}).index('day',['toolId','day']).index('loan',['loanId']),
 activity:defineTable({loanId:v.id('loans'),kind:v.string(),revision:v.number(),reason:v.optional(v.string()),state:v.string(),eventId:v.optional(v.id('outbox'))}).index('loan',['loanId']).index('event',['eventId']),
 outbox:defineTable({loanId:v.id('loans'),recipientId:v.id('users'),kind,revision:v.number(),state:v.union(v.literal('queued'),v.literal('leased'),v.literal('delivered'),v.literal('failed')),attempt:v.number(),nextAttemptAt:v.number(),leaseUntil:v.optional(v.number()),lastErrorCode:v.optional(v.string())}).index('due',['state','nextAttemptAt']).index('lease',['state','leaseUntil']).index('loanRevision',['loanId','revision']),
 deliveries:defineTable({key:v.string(),loanId:v.id('loans'),recipientId:v.id('users'),kind:v.string(),receipt:v.string(),sentAt:v.number(),readAt:v.optional(v.number())}).index('key',['key']).index('loan',['loanId']).index('recipient',['recipientId']).index('unread',['recipientId','readAt']),
 emailJobs:defineTable({deliveryId:v.id('deliveries'),state:v.union(...(['queued','preparing','sending','accepted','failed','uncertain','skipped'] as const).map(v.literal)),attempt:v.number(),token:v.optional(v.string()),leaseUntil:v.optional(v.number()),code:v.optional(v.string()),messageId:v.optional(v.string())}).index('delivery',['deliveryId']).index('state',['state','leaseUntil']),
 commands:defineTable({actorId:v.id('users'),operation:v.string(),key:v.string(),fingerprint:v.string(),result:v.string(),expiresAt:v.number()}).index('key',['actorId','operation','key']).index('expiry',['expiresAt']),
 rates:defineTable({actorId:v.id('users'),operation:v.string(),minute:v.number(),count:v.number()}).index('actor',['actorId','operation','minute']),
 audit:defineTable({actor:v.string(),target:v.string(),before:v.string(),after:v.string(),reason:v.string()}).index('target',['target']),
 boardClock:defineTable({key:v.string(),day:v.string(),zone:v.string()}).index('key',['key']),
 serviceReceipts:defineTable({key:v.string(),expiresAt:v.number()}).index('key',['key']).index('expiry',['expiresAt']),
 servicePages:defineTable({day:v.string(),cursor:v.string()}).index('day',['day']),
 reminderRefs:defineTable({loanId:v.id('loans'),day:v.string()}).index('loanDay',['loanId','day']),
 runs:defineTable({key:v.string(),day:v.string(),startedAt:v.number(),pages:v.number(),eligible:v.number(),delivered:v.number(),skipped:v.number(),failed:v.number()}).index('key',['key']),
 operations:defineTable({code:v.string(),operation:v.string(),execution:v.optional(v.string()),resolved:v.boolean()}).index('open',['resolved']),
});
