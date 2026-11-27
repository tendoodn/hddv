const staging = Object.freeze({
  approval: 'staging-approved',
  authOrigin: 'https://vzunqerkttcctnxzmfot.supabase.co',
  pathPrefix: '',
});
const production = Object.freeze({
  approval: 'production-approved',
  authOrigin: 'https://lggtdlxztweyyzdcjkbg.supabase.co',
  pathPrefix: '/production',
});

export function cloudDeployment(name = 'staging') {
  if (name === 'staging') return staging;
  if (name === 'production') return production;
  return null;
}

export function cloudEligibilityEnabled(env) {
  const approval=cloudDeployment(env.CLOUD_ENVIRONMENT)?.approval;
  return approval==='production-approved' ||
    (approval==='staging-approved' && env.CLOUD_XML_ELIGIBILITY_STAGING===approval);
}

// Supabase sessions can carry account profile metadata in JWT claims.
export function validCloudAuthorization(value) {
  return /^Bearer [A-Za-z0-9_.-]{1,16384}$/.test(value ?? '');
}
