import test from "node:test";
import assert from "node:assert/strict";
import {clearExpiredVerificationCodes} from "../src/travel-plans/retention.js";
test("retention is dry-run by default and scoped to tenant/environment",async()=>{
 const calls=[];
 const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:[{count:2}]};}};
 assert.deepEqual(await clearExpiredVerificationCodes(pool,"tenant","staging"),{dryRun:true,proposal:2,pack:2,total:4});
 assert.equal(calls.length,2);
 for(const {sql,args} of calls){assert.match(sql,/SELECT count/);assert.doesNotMatch(sql,/UPDATE|DELETE/);assert.deepEqual(args,["tenant","staging",200]);}
});
test("enabled cleanup only clears expired code material, not counters or history",async()=>{
 const pool={query:async(sql,args)=>{assert.match(sql,/FOR UPDATE OF v SKIP LOCKED/);assert.match(sql,/SET code_mac=NULL/);assert.match(sql,/v.expires_at<=now\(\)/);assert.doesNotMatch(sql,/DELETE|SET send_count/);assert.deepEqual(args,["tenant","production",50]);return {rowCount:1};}};
 assert.equal((await clearExpiredVerificationCodes(pool,"tenant","production",{dryRun:false,batchSize:50})).total,2);
 await assert.rejects(clearExpiredVerificationCodes(pool,"tenant","production",{dryRun:false,batchSize:1000}));
 await assert.rejects(clearExpiredVerificationCodes(pool,"tenant","unknown"));
});
