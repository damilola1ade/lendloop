import { describe,it,expect } from 'vitest';
import { addDays,boardDay,days,listingSchema,overlaps,parseDay,validateRange,retryDelay } from '../shared/domain';
describe('civil dates L03/L04',()=>{
 it.each(['2027-02-29','2028-02-30','2027-6-08','not-a-date'])('rejects %s',s=>expect(()=>parseDay(s)).toThrow());
 it('counts inclusive dates across leap day and DST without drift',()=>{expect(days('2028-02-28','2028-03-01')).toBe(3);expect(days('2027-03-13','2027-03-15')).toBe(3);expect(validateRange('2027-06-08','2027-06-08','2027-06-08')).toBe(1);expect(validateRange('2027-06-08','2027-06-21','2027-06-08')).toBe(14);expect(validateRange(addDays('2027-06-08',90),addDays('2027-06-08',90),'2027-06-08')).toBe(1);});
 it.each([['2027-06-07','2027-06-08'],['2027-06-10','2027-06-09'],['2027-06-08','2027-06-22'],['2027-09-07','2027-09-07']])('rejects range %s/%s',(a,b)=>expect(()=>validateRange(a,b,'2027-06-08')).toThrow());
 it('includes endpoints but permits adjacency',()=>{expect(overlaps('2027-06-10','2027-06-12','2027-06-12','2027-06-14')).toBe(true);expect(overlaps('2027-06-10','2027-06-12','2027-06-13','2027-06-14')).toBe(false);});
 it('uses board zone at midnight',()=>expect(boardDay(Date.parse('2027-06-08T00:30Z'),'America/New_York')).toBe('2027-06-07'));
});
it('P07 rejects markup, controls and enum escalation',()=>{for(const patch of [{name:'<script>alert(1)</script>'},{name:'drill\nhi'},{category:'Admin'},{description:'x'.repeat(401)},{role:'admin'}])expect(listingSchema.safeParse({name:'Drill',category:'Power tools',condition:'Good',description:'Clean and ready for use.',...patch}).success).toBe(false);});
it('retry budget is bounded and respects Retry-After',()=>{expect(retryDelay(0,120000,()=>0)).toBe(120000);expect(retryDelay(50,0,()=>1)).toBe(7200000);});
