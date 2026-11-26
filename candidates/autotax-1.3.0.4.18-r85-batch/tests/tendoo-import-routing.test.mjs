import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('background routes an existing-NH resume request to the Tendoo service', async () => {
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
  const message = { type: 'autotax-ai-resume-existing-nh', jobKey: 'exact-order' };
  const sender = { url: index };
  const response = await new Promise(resolve => {
    const found = handlers.some(handler => handler(message, sender, resolve) === true);
    assert.equal(found, true, 'Resume must reach the registered service worker listener');
  });
  assert.equal(response.message, message);
  assert.equal(response.sender, sender);
});
