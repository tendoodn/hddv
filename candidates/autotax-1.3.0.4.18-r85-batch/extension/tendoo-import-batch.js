const LOCK_NAME = 'autotax-tendoo-batch-v1';

export async function withTendooImportLock(work) {
  if (!navigator.locks) throw Error('Trình duyệt chưa hỗ trợ khóa nhập hàng.');
  return navigator.locks.request(LOCK_NAME, { ifAvailable: true }, lock => {
    if (!lock) throw Error('Một cửa sổ AutoTax khác đang xử lý nhập hàng.');
    return work();
  });
}

export function legacyImportLocked(receipt) {
  return !!receipt && receipt.state !== 'IMPORT_CANCELED';
}

function outcome(job, legacy, message = '') {
  if (job?.state === 'IMPORTED' || legacy?.state === 'IMPORT_COMPLETED') {
    const code = job?.poCode || legacy?.poCode;
    return { state: 'imported', message: 'Đã nhập hàng' + (code ? ' · ' + code : '') };
  }
  if (job?.state === 'DRAFT_SAVED' || legacy?.state === 'DRAFT_SAVED') {
    const code = job?.poCode || legacy?.poCode;
    return { state: 'draft', message: 'Kiểm tra phiếu nháp' + (code ? ' ' + code : '') };
  }
  if (job?.ticketId && !job.poId && (job.manualLinkRequired || job.state === 'LINKING_REQUIRED') &&
      !job.createNhAttempt && ['TICKET_CREATED', 'EXTRACTING', 'EXTRACTION_UNCERTAIN', 'TICKET_READY',
        'LINKING_REQUIRED', 'TICKET_ALL_LINKED'].includes(job.state)) {
    return { state: 'link', message: 'Mở ticket #' + job.ticketId + ' để kiểm tra SKU và tạo phiếu' };
  }
  if (job?.ticketId && !job.poId && !job.createNhAttempt &&
      ['TICKET_CREATED', 'EXTRACTING', 'EXTRACTION_UNCERTAIN', 'TICKET_READY'].includes(job.state)) {
    return { state: 'ticket', message: 'Đã tạo Ticket #' + job.ticketId + ' · chờ đối soát Tendoo' };
  }
  if (legacyImportLocked(legacy) || (job && !['PNG_REJECTED', 'CANCELLED'].includes(job.state))) {
    return { state: 'review', message: message || 'Cần đối soát trên Tendoo trước khi gửi lại' };
  }
  return { state: 'error', message: message || 'Tendoo chưa xác nhận nhập hàng' };
}

function canStart(job) {
  if (!job || job.state === 'CANCELLED') return true;
  if (job.state === 'PNG_REJECTED') return !job.ticketId && !job.poId;
  if (job.state === 'ORDER_READY') return !!job.poId && !job.apiAttempt;
  return ['TICKET_READY', 'TICKET_ALL_LINKED'].includes(job.state) && !!job.ticketId &&
    !job.poId && !job.createNhAttempt && !job.manualLinkRequired;
}

export class TendooImportContextError extends Error {}

export async function runTendooImportBatch(invoices, { checkQueue, isStopped, readState, start, onStart, onResult }) {
  let finished = 0;
  for (const invoice of invoices) {
    if (isStopped()) break;
    await checkQueue();
    const { job, legacy } = await readState(invoice);
    if (isStopped()) break;
    onStart(invoice, finished);
    let result, contextError;
    if (legacyImportLocked(legacy) || !canStart(job)) {
      result = outcome(job, legacy);
    } else if ((invoice.row?.kind && invoice.row.kind !== 'purchase') ||
               !invoice.row?.key || !Array.isArray(invoice.lines) || !invoice.lines.length) {
      result = { state: 'error', message: 'Thiếu chi tiết hóa đơn mua vào' };
    } else {
      let message = '';
      try {
        await start(invoice, value => { message = value; });
      } catch (error) {
        message = String(error?.message || error);
        if (error instanceof TendooImportContextError) contextError = error;
      }
      const current = await readState(invoice);
      result = outcome(current.job, current.legacy, message);
    }
    onResult(invoice, result);
    finished++;
    if (contextError) throw contextError;
  }
  return finished;
}
