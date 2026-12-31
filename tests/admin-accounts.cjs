// 後台帳號密碼與管理員管理：權限判斷、輸入檢查、新增／設定／重設／移除，以及密碼不外流。
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const token = (uid, provider) => ['h', Buffer.from(JSON.stringify({ sub:uid, firebase:{ sign_in_provider:provider } })).toString('base64url'), 's'].join('.');

function setup() {
  const docs = new Map([
    ['admins/owner', { role:'admin', loginName:'arno', notifyUid:'line_owner' }],
    ['admins/line_partner', { role:'admin' }],
    ['memberProfiles/line_partner', { displayName:'夥伴' }],
  ]);
  const logs = [], authCalls = [], removedCache = [];
  let authError = '', failPatch = false;
  const log = (...parts) => logs.push(parts.join(' '));
  const context = vm.createContext({
    IDENTITY_PROJECT_ID:'p', FIRESTORE_ADMIN_BASE:'https://firestore', LINE_ADMIN_IDS_CACHE_KEY:'ids',
    console:{ info:log, warn:log, error:log }, json_:(value) => JSON.parse(JSON.stringify(value)),
    Utilities:{
      base64DecodeWebSafe:(value) => Buffer.from(value, 'base64url'),
      newBlob:(bytes) => ({ getDataAsString:() => bytes.toString('utf8') }),
      getUuid:() => '00000000-0000-4000-8000-000000000001',
    },
    LockService:{ getScriptLock:() => ({ tryLock:() => true, releaseLock() {} }) },
    CacheService:{ getScriptCache:() => ({ remove:(key) => removedCache.push(key) }) },
    firebaseAdminAccessToken_:(scope) => { assert.match(scope, /identitytoolkit$/); return 'service-token'; },
    firebaseLookupUser_:(value) => { if (!value) throw new Error('firebase_token_missing'); return { uid:JSON.parse(Buffer.from(value.split('.')[1], 'base64url')).sub }; },
    identityAdminGetDoc_:(collection, id) => docs.get(`${collection}/${id}`) || null,
    identityEncodeValue_:(value) => ({ mapValue:{ fields:value } }),
    identityAdminDeleteDoc_:(collection, id) => docs.delete(`${collection}/${id}`),
    identityDecodeMap_:(fields) => fields, lineCustomerUserId_:({ ownerUid }) => ownerUid.startsWith('line_') ? 'U1' : '',
    identityAdminFetch_:(url, options) => url.endsWith(':commit') ? (() => {
      if (!failPatch) for (const write of JSON.parse(options.payload).writes) {
        if (write.delete) docs.delete(write.delete.split('/documents/')[1]);
        else docs.set(write.update.name.split('/documents/')[1], write.update.fields);
      }
      return { getResponseCode:() => failPatch ? 500 : 200 };
    })() : ({ getResponseCode:() => 200, getContentText:() => JSON.stringify({ documents:[...docs].filter(([key]) => key.startsWith('admins/')).map(([key, fields]) => ({ name:`x/${key}`, fields })) }) }),
    UrlFetchApp:{ fetch:(url, options) => {
      authCalls.push({ action:url.split('/accounts')[1], ...JSON.parse(options.payload) });
      return { getResponseCode:() => authError ? 400 : 200, getContentText:() => authError ? JSON.stringify({ error:{ message:authError } }) : '{}' };
    } },
  });
  vm.runInContext(read('apps-script/AdminAccounts.gs'), context);
  const run = (action, payload, idToken = token('owner', 'password')) => context.routeAdminAccountPost_({ action:`admin_account_${action}`, idToken, ...payload });
  return { docs, logs, authCalls, removedCache, context, run, authError:(value) => { authError = value; }, failPatch:(value) => { failPatch = value; } };
}

// 權限：非管理員、沒登入、設定過帳號卻用 LINE 登入的，都不能操作。
{
  const t = setup(), input = { name:'小花', loginName:'flower', password:'secret-password' };
  assert.equal(t.run('create', input, token('customer', 'password')).code, 'admin_required');
  assert.equal(t.run('create', input, '').code, 'admin_required');
  for (const action of ['list', 'setup', 'password', 'remove']) assert.equal(t.run(action, { uid:'owner', ...input }, token('customer', 'custom')).code, 'admin_required');
  assert.equal(t.authCalls.length, 0);
  assert.equal(t.context.routeAdminAccountPost_({ action:'toString' }), null);
}
// 新增
{
  const t = setup();
  assert.equal(t.run('create', { name:'小花', loginName:'a b', password:'secret-password' }).code, 'invalid_login_name');
  assert.equal(t.run('create', { name:'小花', loginName:'x@y.com', password:'secret-password' }).code, 'invalid_login_name');
  assert.equal(t.run('create', { name:'小花', loginName:'flower', password:'short' }).code, 'invalid_password');
  assert.equal(t.run('create', { name:' ', loginName:'flower', password:'secret-password' }).code, 'invalid_name');
  assert.equal(t.authCalls.length, 0);
  const created = t.run('create', { name:'小花', loginName:' Flower ', password:'secret-password' });
  assert.equal(created.ok, true);
  assert.equal(t.authCalls[0].email, 'flower@admin.77waxing.invalid');
  const saved = t.docs.get(`admins/${created.uid}`);
  assert.equal(saved.loginName, 'flower'); assert.equal(saved.createdBy, 'owner');
  t.authError('EMAIL_EXISTS');
  assert.equal(t.run('create', { name:'小草', loginName:'flower', password:'secret-password' }).code, 'login_name_taken');
  assert.doesNotMatch(JSON.stringify([...t.docs]) + t.logs.join('\n'), /secret-password/, 'password never reaches Firestore or logs');
}
// 名單沒寫成功時收回剛建立的帳號
{
  const t = setup(); t.failPatch(true);
  assert.equal(t.run('create', { name:'小花', loginName:'flower', password:'secret-password' }).code, 'admin_account_failed');
  assert.deepEqual(t.authCalls.map((call) => call.action), ['', ':delete']);
}
// 等鎖時被移除的人，拿到鎖之後不能再操作
{
  const t = setup();
  t.context.LockService.getScriptLock = () => ({ tryLock:() => { t.docs.delete('admins/owner'); return true; }, releaseLock() {} });
  assert.equal(t.run('remove', { uid:'line_partner' }).code, 'admin_required');
  assert.equal(t.docs.has('admins/line_partner'), true);
}
// 原本用 LINE 的管理員設定帳號：換成獨立 uid，LINE uid 不再有權限也沒有密碼，通知對象不變
{
  const t = setup(), line = token('line_partner', 'custom');
  const { uid } = t.run('setup', { loginName:'partner', password:'secret-password' }, line);
  assert.match(uid, /^admin_/);
  assert.deepEqual(t.authCalls.map((call) => call.localId), [uid], 'the LINE member account never gets a password');
  assert.equal(t.docs.has('admins/line_partner'), false);
  assert.equal(t.docs.get(`admins/${uid}`).notifyUid, 'line_partner');
  assert.equal(t.docs.get(`admins/${uid}`).name, '夥伴');
  assert.equal(t.run('list', {}, line).code, 'admin_required');
  assert.equal(t.run('setup', { loginName:'other', password:'secret-password' }).code, 'already_set');
}
// 設定失敗時舊權限要留著，不能把人鎖在外面
{
  const t = setup(); t.failPatch(true);
  assert.equal(t.run('setup', { loginName:'partner', password:'secret-password' }, token('line_partner', 'custom')).code, 'admin_account_failed');
  assert.equal(t.docs.has('admins/line_partner'), true);
  assert.equal(t.authCalls.at(-1).action, ':delete');
}
// 重設密碼與替對方設定帳號
{
  const t = setup();
  assert.equal(t.run('password', { uid:'nobody', password:'secret-password' }).code, 'admin_missing');
  assert.equal(t.run('password', { uid:'line_partner', password:'secret-password' }).code, 'invalid_login_name');
  const { uid } = t.run('password', { uid:'line_partner', loginName:'partner', password:'secret-password' });
  assert.equal(t.docs.get(`admins/${uid}`).notifyUid, 'line_partner');
  assert.equal(t.run('password', { uid, loginName:'ignored', password:'another-password' }).ok, true);
  assert.equal(t.docs.get(`admins/${uid}`).loginName, 'partner');
  assert.equal(t.authCalls.at(-1).email, undefined, 'reset keeps the account name');
}
// 名單與移除
{
  const t = setup();
  const { admins } = t.run('list', {});
  assert.deepEqual(admins.map(({ name, loginName, me, lineNotify }) => [name, loginName, me, lineNotify]), [['未命名管理員', 'arno', true, true], ['夥伴', '', false, true]]);
  assert.equal(t.run('remove', { uid:'owner' }).code, 'remove_self');
  t.authError('INTERNAL');
  const created = 'admin_1'; t.docs.set(`admins/${created}`, { loginName:'flower' });
  assert.equal(t.run('remove', { uid:created }).ok, true, 'rights are gone even when account cleanup fails');
  assert.equal(t.docs.has(`admins/${created}`), false);
  assert.deepEqual(t.removedCache, ['ids']);
  t.authError('');
  assert.equal(t.run('remove', { uid:'line_partner' }).ok, true);
  assert.equal(t.authCalls.length, 1, 'a LINE member without a password keeps the member account untouched');
}
// LINE 店家通知：換過 uid 的管理員照舊送到原本的 LINE
{
  const partner = `U${'a'.repeat(32)}`, owner = `U${'b'.repeat(32)}`;
  const documents = [{ name:'x/admins/admin_1', fields:{ notifyUid:{ stringValue:`line_${partner}` } } }, { name:'x/admins/admin_2', fields:{ notifyUid:{ stringValue:'legacy' } } }, { name:'x/admins/admin_3', fields:{} }];
  const context = vm.createContext({ console, FIRESTORE_ADMIN_BASE:'', CacheService:{ getScriptCache:() => ({ get:() => null, put() {} }) },
    identityAdminGetDoc_:(_collection, id) => id === 'legacy' ? { lineUserId:owner } : null,
    identityAdminFetch_:() => ({ getResponseCode:() => 200, getContentText:() => JSON.stringify({ documents }) }) });
  vm.runInContext(read('apps-script/LineNotify.gs'), context);
  assert.deepEqual([...context.lineAdminUserIds_()], [partner, owner]);
}
// 名單仍只能由 Apps Script 寫入；前後端用同一個內部網域
const rules = read('firebase/firestore.rules');
assert.match(rules, /match \/admins\/\{uid\} \{[\s\S]*?allow write: if false;/);
assert.match(read('assets/admin-accounts.js'), /LOGIN_DOMAIN = "admin\.77waxing\.invalid"/);
assert.match(read('apps-script/CustomerRecords.gs'), /function recordAdmin_\(p\) \{\s*return adminUid_\(p\.idToken\);/);
console.log('PASS: admin accounts — access rules, create, first-time setup, reset, remove, no password in logs or Firestore');
