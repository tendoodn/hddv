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
