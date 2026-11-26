const AUTH_ORIGIN = 'https://vzunqerkttcctnxzmfot.supabase.co';
const TENDOO = 'https://apiv3.tendoo.vn';
const VOUCHERS = '/ai-gateway/api/proxy/warehouse-service/api/v2/ai-vouchers';
const ORDER = '/warehouse/v2/purchase-orders/detail';
const NIL = '00000000-0000-0000-0000-000000000000';
const uuid = value => typeof value === 'string' && value !== NIL &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const code = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const ticketId = value => typeof value === 'string' && /^\d{1,14}$/.test(value);
const taxId = value => typeof value === 'string' && /^(?:\d{10}|\d{12}|\d{13})$/.test(value);
const bearer = value => /^Bearer [A-Za-z0-9._~+\/=-]{20,8192}$/.test(value || '');
const stateText = value => String(value ?? '').trim().toLowerCase();
const failure = (error, status) => Object.assign(new Error(error), {status});
const denied = () => failure('journal_access_denied', 403);
const unavailable = () => failure('journal_provider_unavailable', 503);
const pending = () => failure('journal_evidence_pending', 409);

async function json(fetcher, url, headers, body, allowMissing = false) {
  const res = await fetcher(url, {
    method: body ? 'POST' : 'GET', headers, ...(body && {body:JSON.stringify(body)}),
    cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(6000),
  });
  if (res.status === 401 || res.status === 403) throw denied();
  if (allowMissing && res.status === 404) throw pending();
  if (!res.ok) throw unavailable();
  return res.json();
}

export async function verifyScope(req, env, requested, fetcher = fetch, now = Date.now()) {
  if (!requested || !taxId(requested.mst) ||
      ![requested.userId,requested.tendooAccountId,requested.storeId,requested.businessId].every(uuid)) throw denied();
  const auto = req.headers.get('Authorization');
  const tendoo = req.headers.get('X-AutoTax-Tendoo-Authorization');
  if (!bearer(auto) || !bearer(tendoo)) throw failure('journal_session_required', 401);
  const authHeaders = {'Authorization':auto,'apikey':env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
  const auth = (path, body) => json(fetcher, AUTH_ORIGIN + path, authHeaders, body);
  const user = await auth('/auth/v1/user');
  if (user?.id !== requested.userId || user?.is_anonymous || !user?.email_confirmed_at) throw denied();
  const params = {p_mst:requested.mst};
  const [personal, entitlement] = await Promise.all([
    auth('/rest/v1/rpc/autotax_cloud_personal_allowed_v1', params),
    auth('/rest/v1/rpc/autotax_tendoo_entitlement_v125', params),
  ]);
  if (personal !== true || entitlement?.allowed !== true || entitlement.mode !== 'mst' ||
      entitlement.mst !== requested.mst || entitlement.package_code !== 'TENDOO365' ||
      entitlement.feature !== 'tendoo_import_stock' || entitlement.validity_days !== 365 ||
      !(Date.parse(entitlement.expires_at) > now)) throw denied();
  const tendooGet = (path, business = false, allowMissing = false) => json(fetcher, TENDOO + path,
    {'Authorization':tendoo,'app-platform':'web','Accept':'application/json',
      ...(business && {'x-business-id':requested.businessId})}, null, allowMissing);
  const info = (await tendooGet('/user/v2/auth/info'))?.data;
  const store = info?.business_info?.current_store;
  const membership = Array.isArray(info?.business_info?.list_store) ?
    info.business_info.list_store.find(item=>item?.id===requested.storeId) : null;
  const businessId = info?.business_info?.current_role?.business_id || membership?.business_id;
  if (info?.account?.id !== requested.tendooAccountId || store?.id !== requested.storeId ||
      businessId !== requested.businessId || !store?.store_phone) throw denied();
  const confirmed = (await tendooGet('/business/v3/stores/' + requested.storeId))?.data;
  const phone = value => String(value ?? '').replace(/\D/g, '').replace(/^84(?=\d{9}$)/, '0');
  if (confirmed?.id !== requested.storeId || !phone(confirmed.store_phone) ||
      phone(confirmed.store_phone) !== phone(store.store_phone)) throw denied();
  return {scope:{subject:user.id,taxId:requested.mst,tendooAccountId:info.account.id,storeId:store.id,businessId},
    get:path=>tendooGet(path, true, true)};
}

// Compare the hash of an upload response URL. Neither URL is stored or fetched.
async function imageHash(voucher) {
  const images = voucher?.imageUrls;
  if (!Array.isArray(images) || images.length !== 1 || typeof images[0] !== 'string' ||
      images[0].length > 4096) throw pending();
  let url;
  try { url = new URL(images[0]); } catch { throw pending(); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hash) throw pending();
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.href));
  return Array.from(new Uint8Array(bytes), byte=>byte.toString(16).padStart(2,'0')).join('');
}

function voucherOrder(voucher) {
  const ids = [voucher.purchaseOrderId,voucher.poId].filter(Boolean);
  const ref = {poCode:voucher.appVoucherCode,poId:ids[0]};
  if (!ref.poCode && !ids.length) return null;
  if (!code(ref.poCode) || ids.some(id=>!uuid(id)||id!==ref.poId)) throw pending();
  return ref;
}

async function observedOrder(session, reference, id, expectedSeller, prior) {
  const q = new URLSearchParams({business_id:session.scope.businessId,purchase_order_code:reference.poCode,
    is_staff:'true',is_updated_price:'false',...(reference.poId && {id:reference.poId})});
  const detail = (await session.get(ORDER + '?' + q))?.data;
  if (!uuid(detail?.id) || (reference.poId && detail.id!==reference.poId) ||
      detail.purchase_order_code!==reference.poCode || detail.business_id!==session.scope.businessId) throw pending();
  const identifiers = {ticketId:id,poId:detail.id,poCode:reference.poCode};
  const status = stateText(detail.purchase_order_status || detail.state);
  const payment = stateText(detail.payment_status || detail.payment_state);
  const unpaid = ['un_paid','unpaid'].includes(payment);
  if (['canceled','cancelled'].includes(status)) {
    // The observed order-level payment_cancelled flag is insufficient to
    // establish that the original cash voucher was independently voided.
    if (prior?.originalPaymentId || prior?.state==='IMPORTED' || !unpaid ||
        Number(detail.refund_amount ?? 0)!==0 || (detail.refund_payments?.length ?? 0)!==0 ||
        ['refund','refunded'].includes(stateText(detail.refund_state))) throw pending();
    return {...identifiers,state:'CANCELLED'};
  }
  const supplier = detail.supplier_info;
  const seller = String(supplier?.billing_info?.tax_code || supplier?.tax_code || '').replace(/\D/g,'');
  if (seller && seller !== expectedSeller) throw pending();
  const persisted = uuid(detail.supplier_id) && (!supplier?.id || supplier.id===detail.supplier_id) &&
    typeof supplier?.contact_name==='string' && supplier.contact_name.trim().length>0;
  if (status==='processing' && unpaid) return {...identifiers,state:persisted?'DRAFT_SAVED':'ORDER_READY'};
  if (status==='completed' && payment==='paid' && persisted) {
    const payments = Array.isArray(detail.payments) ? detail.payments : [];
    const originalPaymentId = payments.length===1 && Number(payments[0]?.amount)>0 &&
      uuid(payments[0]?.payment_method_id || payments[0]?.payment_source_id) ?
      payments[0]?.transaction_id : payments.length===0 ? detail.transaction_id : null;
    if (uuid(originalPaymentId)) return {...identifiers,state:'IMPORTED',originalPaymentId};
  }
  throw pending();
}

export async function readEvidence(session, identity, current, proposedTicket) {
  const prior = current.record;
  const isNew = current.pending === 'upload_ticket';
  const id = isNew ? proposedTicket : prior?.ticketId;
  if (!ticketId(id)) throw pending();
  if (prior?.poId && !isNew)
    return observedOrder(session,prior,id,JSON.parse(identity)[3].replace(/\D/g,''),prior);
  const reply = await session.get(VOUCHERS + '/' + id);
  const voucher = reply?.data && !Array.isArray(reply.data) ? {...reply,...reply.data} : reply;
  if (String(voucher?.voucherId ?? '')!==id ||
      (reply?.voucherId != null && String(reply.voucherId)!==id) ||
      (voucher?.businessId && voucher.businessId!==session.scope.businessId)) throw pending();
  if (isNew && (!current.sourceHash || current.sourceHash !== await imageHash(voucher))) throw pending();
  const ref = voucherOrder(voucher);
  if (ref) return observedOrder(session,ref,id,JSON.parse(identity)[3].replace(/\D/g,''),prior);
  const status = stateText(voucher.status || voucher.voucherStatus);
  if (status==='deleted' || ['canceled','cancelled'].includes(status))
    return {ticketId:id,state:status==='deleted'?'CANCELLED':'TICKET_CANCELLED'};
  const total=Number(voucher.totalProducts), linked=Number(voucher.linkedProducts);
  if (voucher.extractStatus==='SUCCESS' && Number.isInteger(total) && total>0 &&
      Number.isInteger(linked) && linked>=0 && linked<=total)
    return {ticketId:id,state:total===linked?'TICKET_ALL_LINKED':'LINKING_REQUIRED'};
  return {ticketId:id,state:'TICKET_CREATED'};
}
