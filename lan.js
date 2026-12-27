// تبويب «شبكة البيت»: كل الأوامر بتروح لبرنامج start-lan.bat على نفس الجهاز
const LAN_URL = 'http://127.0.0.1:8900';
let lanState = null, lanPicked = null, lanDrawn = '', lanBusy = false;

async function lanApi(path, body, ms = 20000) {
  let response;
  try {
    response = await fetch(LAN_URL + path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(ms), cache: 'no-store',
      headers: { 'X-Arabic-Dub': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch { throw Object.assign(new Error('برنامج الشبكة مش شغال. افتح start-lan.bat من مجلد الإضافة وسيبه مفتوح.'), { offline: true }); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'خطأ ' + response.status), { code: data.code });
  return data;
}

function lanSay(text) { $('lanStatus').textContent = text; }

function lanDraw(s) {
  // علامة كلمة السر بتتظبط على حالة الهوست لما تتغير بس، عشان مانمسحش اختيار المستخدم
  if (s?.role === 'host' && (lanState?.role !== 'host' || lanState.locked !== s.locked)) {
    $('lanLock').checked = s.locked;
    $('lanPasswordRow').hidden = !s.locked;
  }
  lanState = s;
  const inside = !!s?.role, host = s?.role === 'host';
  $('lanShareRow').hidden = $('lanDeviceRow').hidden = inside;
  $('lanHostCard').hidden = inside && !host;
  $('lanHostHeading').textContent = host ? 'كلمة سر الهوست' : 'اعمل هوست';
  $('lanCreate').hidden = host;
  $('lanSavePassword').hidden = !host;
  $('lanJoinCard').hidden = inside;
  $('lanMembersCard').hidden = $('lanUseCard').hidden = !inside;
  $('lanLeave').textContent = host ? 'اقفل الهوست' : 'اخرج من الهوست';
  for (const id of ['lanCreate', 'lanFind', 'lanUseAddress', 'lanJoin']) $(id).disabled = !s || lanBusy;
  if (!inside) return;
  $('lanMembers').replaceChildren(...s.members.map(d => {
    const row = document.createElement('div');
    row.className = 'slot';
    const count = ['llama', 'ollama', 'lms'].reduce((n, k) => n + (d.models?.[k]?.length || 0), 0);
    row.textContent = `${d.name}${d.self ? ' (أنت)' : ''}${d.host ? ' — صاحب الهوست' : ''} · ${count} موديل · ${d.voice ? 'صوت ✓' : 'من غير صوت'}`;
    return row;
  }));
  $('lanVoice').replaceChildren(new Option('تلقائي (جهازي الأول)', ''),
    ...s.members.filter(d => d.voice).map(d => new Option(d.self ? 'جهازي' : d.name, d.id)));
}

// الحالة بتتحدث كل 3 ثوانٍ، والقوائم بتتعاد رسمها بس لو حاجة اتغيرت
async function lanRefresh(force) {
  let s = null, message;
  try {
    s = await lanApi('/lan/status', null, 3000);
    message = !s.role ? s.notice || 'اعمل هوست من هنا، أو ادخل هوست حد على نفس الشبكة.'
      : s.role === 'host' ? `الهوست «${s.name}» شغال ${s.locked ? '🔒 بكلمة سر' : '— من غير كلمة سر'} · العنوان: ${s.address.join(' ، ') || '—'}`
      : s.host_online ? `متصل بالهوست «${s.name}»` : `الهوست «${s.name}» مش رد دلوقتي، بنحاول تاني…`;
  } catch (e) { message = e.message; }
  // البرنامج اتقفل واتفتح من جديد: مفيش شبكة لحد ما المستخدم يدخل تاني
  const on = !!s?.role;
  const saved = await chrome.storage.local.get({ lanOn: false, lanVoice: '' });
  if (s && saved.lanOn !== on) await setLocal({ lanOn: on });
  const drawn = JSON.stringify([s, lanBusy]);
  const members = JSON.stringify(s?.members || []);
  const changed = members !== JSON.stringify(lanState?.members || []);
  if (force || drawn !== lanDrawn) {
    lanDrawn = drawn;
    lanDraw(s);
    if (on) $('lanVoice').value = s.members.some(d => d.id === saved.lanVoice) ? saved.lanVoice : '';
    lanSay(message);
  }
  if (changed && s) { await loadModels(); await pollStats(); }
}

async function lanAction(work) {
  if (lanBusy) return;
  lanBusy = true;
  lanDraw(lanState);
  let error = '';
  try { await work(); } catch (e) { error = e.message; }
  lanBusy = false;
  await lanRefresh(true);
  if (error) lanSay('❌ ' + error);
}

function lanNewPassword() {
  if (!$('lanLock').checked) return null;
  const value = $('lanPassword').value;
  if (value.length < 4) throw new Error('اكتب كلمة سر من 4 حروف على الأقل، أو شيل علامة كلمة السر.');
  return value;
}
const lanMe = () => ({ device: $('lanDevice').value.trim(), share: $('lanShare').checked });

async function lanEnter(target, password) {
  await lanApi('/lan/join', { ...lanMe(), ip: target.ip, port: target.port, password });
  await setLocal({ lanOn: true });
  lanPicked = null;
  $('lanJoinPassword').value = '';
  $('lanJoinPasswordRow').hidden = $('lanJoin').hidden = true;
  $('lanHosts').replaceChildren();
}
function lanPick(target) {
  lanPicked = target;
  $('lanJoinPasswordRow').hidden = $('lanJoin').hidden = false;
  $('lanJoinPassword').focus();
  lanSay(`اكتب كلمة سر «${target.name}» واضغط دخول.`);
}
async function lanConnect(target) {
  if (target.locked) return lanPick(target);
  await lanAction(async () => {
    try { await lanEnter(target); }
    catch (e) { if (e.code === 'password') lanPick(target); throw e; }
  });
}

$('lanLock').addEventListener('change', () => { $('lanPasswordRow').hidden = !$('lanLock').checked; });
$('lanCreate').onclick = () => lanAction(async () => {
  await lanApi('/lan/host', { ...lanMe(), name: lanMe().device, password: lanNewPassword() });
  await setLocal({ lanOn: true });
  $('lanPassword').value = '';
});
$('lanSavePassword').onclick = () => lanAction(async () => {
  await lanApi('/lan/password', { password: lanNewPassword() });
  $('lanPassword').value = '';
});
$('lanFind').onclick = () => lanAction(async () => {
  const { hosts } = await lanApi('/lan/find', {});
  $('lanHosts').replaceChildren(...hosts.map(h => {
    const row = document.createElement('div'), name = document.createElement('input'), join = document.createElement('button');
    row.className = 'slot';
    name.type = 'text'; name.readOnly = true; name.value = `${h.locked ? '🔒 ' : ''}${h.name} (${h.ip})`;
    join.type = 'button'; join.textContent = 'دخول'; join.onclick = () => lanConnect(h);
    row.append(name, join);
    return row;
  }));
  if (!hosts.length) throw new Error('مفيش هوست ظاهر. اتأكد إنه شغال وعلى نفس الشبكة، أو اكتب عنوانه.');
});
$('lanJoin').onclick = () => lanPicked && lanAction(() => lanEnter(lanPicked, $('lanJoinPassword').value));
$('lanUseAddress').onclick = () => {
  const match = $('lanAddress').value.trim().match(/^((?:\d{1,3}\.){3}\d{1,3})(?::(\d{1,5}))?$/);
  if (!match) return lanSay('اكتب العنوان بالشكل 192.168.1.10');
  return lanConnect({ ip: match[1], port: Number(match[2] || 8901), name: match[1] });
};
$('lanVoice').addEventListener('change', async () => {
  await setLocal({ lanVoice: $('lanVoice').value });
  await loadModels();
});
$('lanLeave').onclick = () => lanAction(async () => {
  await lanApi('/lan/leave', {});
  await setLocal({ lanOn: false });
});
lanRefresh(true);
setInterval(() => lanRefresh(false), 3000);
