// Retain resend counters, remove expired keyed verification-code material.
// Table names are fixed, not supplied by callers.
const sources=[
  ["twe.proposal_verifications","twe.proposal_shares"],
  ["twe.travel_pack_verifications","twe.travel_pack_shares"],
];
export async function clearExpiredVerificationCodes(pool,organisationId,environment,{dryRun=true,batchSize=200}={}) {
  if(!organisationId||!["development","test","staging","production"].includes(environment))throw new Error("Retention requires an explicit tenant and environment.");
  if(!Number.isInteger(batchSize)||batchSize<1||batchSize>500||typeof dryRun!=="boolean")throw new Error("Invalid retention options.");
  const counts=[];
  for(const [table,shares] of sources){
    const candidate=`SELECT v.organisation_id,v.share_id FROM ${table} v JOIN ${shares} s
      ON s.organisation_id=v.organisation_id AND s.id=v.share_id
      WHERE v.organisation_id=$1 AND s.environment=$2 AND v.code_mac IS NOT NULL
      AND (v.expires_at<=now() OR s.expires_at<=now() OR s.revoked_at IS NOT NULL OR v.attempts>=5)
      ORDER BY v.expires_at,v.share_id LIMIT $3`;
    const sql=dryRun?`SELECT count(*)::int AS count FROM (${candidate}) c`:
      `WITH candidates AS (${candidate} FOR UPDATE OF v SKIP LOCKED)
      UPDATE ${table} v SET code_mac=NULL FROM candidates c
      WHERE v.organisation_id=c.organisation_id AND v.share_id=c.share_id
      AND v.code_mac IS NOT NULL AND (v.expires_at<=now() OR v.attempts>=5 OR EXISTS
      (SELECT 1 FROM ${shares} s WHERE s.organisation_id=v.organisation_id AND s.id=v.share_id
      AND s.environment=$2 AND (s.expires_at<=now() OR s.revoked_at IS NOT NULL)))`;
    const result=await pool.query(sql,[organisationId,environment,batchSize]);
    counts.push(dryRun?result.rows[0].count:result.rowCount);
  }
  return {dryRun,proposal:counts[0],pack:counts[1],total:counts[0]+counts[1]};
}
