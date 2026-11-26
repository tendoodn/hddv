import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('background routes both existing-order resume and readback requests', async () => {
  const source = readFileSync(new URL('../extension/background.js', import.meta.url), 'utf8');
  const handlers = [];
  const event = { addListener() {} };
  const index = 'chrome-extension://autotax-test/index.html';
  const context = {
    importScripts() {},
    chrome: {
      runtime: {
        getURL: file => new URL(file, index).href,
        getManifest: () => ({}),
        onMessage: { addListener: handler => handlers.push(handler) },
        onMessageExternal: event, onInstalled: event, onStartup: event
      },
      permissions: { onAdded: event, onRemoved: event },
      sidePanel: { setPanelBehavior: async () => {}, setOptions: async () => {} },
      tabs: { onActivated: event, onUpdated: event, onRemoved: event },
      webRequest: { onHeadersReceived: event, onCompleted: event }
    },
    AutoTaxTendooDirect: { onAction: async (message, sender) => ({ message, sender }) }
  };
  runInNewContext(source, context);
  const sender = { url: index };
  for (const type of ['autotax-ai-resume-existing-nh', 'autotax-ai-reconcile-jobs']) {
    const message = { type, jobKey: 'exact-order' };
    const response = await new Promise(resolve => {
      const found = handlers.some(handler => handler(message, sender, resolve) === true);
      assert.equal(found, true, type + ' must reach the registered service worker listener');
    });
    assert.equal(response.message, message);
    assert.equal(response.sender, sender);
  }
});
