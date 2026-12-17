// Draft amendments never change the published status or the approved revision.
export function amendmentEligible(plan) {
  return Boolean(plan?.approved_revision_id&&!plan.amendment_status&&(
    plan.stage==="proposal"&&["approved","sent","viewed","accepted","declined","expired"].includes(plan.status) ||
    plan.stage==="pack"&&["approved","delivered"].includes(plan.status)
  ));
}

export function amendmentTransition(state,action,{canWrite=false,canReview=false,canApprove=false}={}) {
  const rules={
    review:{from:["draft"],allowed:canReview,state:"ready_for_review"},
    approve:{from:["draft","ready_for_review"],allowed:canApprove,state:"approved"},
    return:{from:["ready_for_review","approved"],allowed:canApprove,state:"draft"},
    discard:{from:["draft","ready_for_review","approved"],allowed:canApprove||(canWrite&&state==="draft"),state:null},
  };
  const rule=Object.hasOwn(rules,action)?rules[action]:null;
  if(!rule||!rule.from.includes(state))return {allowed:false,status:409,message:"The update cannot transition from its current state."};
  if(!rule.allowed)return {allowed:false,status:403,message:"You do not have permission to perform this update action."};
  return {allowed:true,state:rule.state};
}
