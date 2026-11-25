// TP Office: isolated database, never use any AutoTax project/key.
// A publishable key is safe in client code; secret/service_role keys are NOT.
// This project key must be populated from Supabase qzqpsnbdyyginlplhacd.
window.TP_CONFIG = Object.freeze({
  url: 'https://qzqpsnbdyyginlplhacd.supabase.co',
  publishableKey: '',
  wasmAvailable: false // set true only after /tp/engine.wasm is compiled and published
});
