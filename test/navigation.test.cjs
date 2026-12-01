const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createNavigation } = require('../public/navigation.js');

function browser(hash = '') {
  const listeners = new Map();
  const window = { location: { hash, search: '' }, listeners,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name), dispatch: name => listeners.get(name)?.() };
  return window;
}

test('direct translation hashes route to the page and synchronize back navigation', () => {
  const window = browser('#translate'), routes = [], left = [];
  const navigation = createNavigation({ window, onNavigate: view => routes.push(view), onLeave: view => left.push(view),
    allowedViews: ['home', 'review', 'translate'] });
  navigation.initialize();
  assert.deepEqual(routes, ['translate']);
  navigation.navigate('review');
  assert.equal(window.location.hash, '#review');
  assert.deepEqual(routes, ['translate', 'review']);
  assert.deepEqual(left, ['translate']);
  navigation.dispose();
});

test('OAuth callback hashes are preserved and do not become application routes', () => {
  const window = browser('#access_token=fake-token&type=recovery'), routes = [];
  const navigation = createNavigation({ window, onNavigate: view => routes.push(view),
    allowedViews: ['home', 'translate'], hasPendingAuthCallback: () => true });
  navigation.initialize();
  assert.deepEqual(routes, ['home']);
  assert.equal(window.location.hash, '#access_token=fake-token&type=recovery');
  navigation.navigate('translate');
  assert.equal(window.location.hash, '#access_token=fake-token&type=recovery');
  assert.deepEqual(routes, ['home', 'translate']);
  navigation.dispose();
});

test('unsupported hashes safely resolve to home and auth callbacks can be disposed', () => {
  const window = browser('#not-a-route'), routes = [];
  const navigation = createNavigation({ window, onNavigate: view => routes.push(view), allowedViews: ['home', 'translate'] });
  navigation.initialize();
  assert.deepEqual(routes, ['home']);
  navigation.dispose();
  assert.equal(window.listeners.has('hashchange'), false);
});
