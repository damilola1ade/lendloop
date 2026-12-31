import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';
const crons=cronJobs();
crons.interval('Reconcile board date, expire requests and recover dispatches',{minutes:1},internal.maintenance.tick,{});
export default crons;
