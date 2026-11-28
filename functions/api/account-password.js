import {handlePasswordMutation} from '../../cloudflare/pages/password-mutation-gateway.mjs';

// Defaults to disabled; handler refuses all non-staging project/origin combinations.
export function onRequest({request, env}) {
  return handlePasswordMutation(request, env);
}
