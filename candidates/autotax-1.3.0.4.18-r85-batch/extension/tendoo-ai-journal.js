(() => {
  'use strict';
  const key = 'autotax_ai_ticket_jobs_v1';
  const read = async () => (await chrome.storage.local.get(key))[key] || {};

  function update(jobKey, apply) {
    return navigator.locks.request('autotax-tendoo-ai-journal', async () => {
      const jobs = await read();
      const current = jobs[jobKey];
      const next = apply(current);
      if (!next) return { applied: false, job: current };
      jobs[jobKey] = next;
      await chrome.storage.local.set({ [key]: jobs });
      return { applied: true, job: next };
    });
  }

  globalThis.AutoTaxAiJournal = Object.freeze({ read, update });
})();
