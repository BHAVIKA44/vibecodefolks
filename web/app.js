const element = (id) => document.getElementById(id);
const text = (tag, value, className) => {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
};

let pending = null;
let requestController = null;
let generation = 0;
let snapshotEvidence = null;
let localEvidence = null;
let evidenceRequest = null;
let codeSelection = 0;
let changedFiles = [];
let fileGroups = [];
function clearGraph(notice = 'No current change flow. Generate an explanation to explore supported connections.') {
  element('change-graph').replaceChildren();
  element('graph-notice').textContent = notice;
  const detail = element('graph-detail');
  detail.replaceChildren(text('p', 'No current change flow. Read the overview and explore the changed files instead.', 'muted'));
}
function selectTab(name) {
  for (const tab of ['overview','code','flow','quiz']) {
    element(`panel-${tab}`).hidden = tab !== name;
    element(`tab-${tab}`).className = tab === name ? 'tab active' : 'tab';
    element(`tab-${tab}`).setAttribute('aria-selected', String(tab === name));
  }
}
for (const tab of ['overview','code','flow','quiz']) {
  element(`tab-${tab}`).addEventListener('click', () => {
    selectTab(tab);
    if (tab === 'code' && !codeSelection && changedFiles.length) showCode(changedFiles[0].path);
  });
}
element('file-search').addEventListener('input', () => {
  const query = element('file-search').value.toLowerCase();
  for (const entry of changedFiles) entry.item.hidden = !entry.path.toLowerCase().includes(query);
  for (const group of fileGroups) group.heading.hidden = !changedFiles.some(entry => entry.folder === group.folder && !entry.item.hidden);
});
function renderDiffExcerpt(excerpt, ref) {
  const lines = document.createElement('div'); lines.className = 'diff-lines';
  let oldLine = 0, newLine = 0, active = false, importContext = false, highlighted = null;
  for (const line of excerpt.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) { oldLine = Number(hunk[1]); newLine = Number(hunk[2]); active = true; importContext = false; lines.append(text('div', line, 'diff-hunk')); continue; }
    if (line === '[Additional import context from the current file]') { importContext = true; lines.append(text('div', line, 'diff-hunk')); continue; }
    if (importContext) {
      const ctxMatch = /^(\d+): (.*)$/.exec(line);
      if (ctxMatch) {
        const newNumber = Number(ctxMatch[1]);
        const hit = ref && ref.side === 'new' && newNumber >= ref.start && newNumber <= ref.end;
        const row = document.createElement('div'); row.className = `diff-row context${hit ? ' highlighted' : ''}`;
        row.append(text('span', '', 'line-number'), text('span', newNumber, 'line-number'), text('code', ` ${ctxMatch[2]}`, 'line-code'));
        lines.append(row); if (hit && !highlighted) highlighted = row;
        continue;
      }
    }
    if (!active || !line || ![' ', '+', '-'].includes(line[0])) { if (line) lines.append(text('div', line, 'diff-hunk')); continue; }
    const kind = line[0]; const oldNumber = kind === '+' ? null : oldLine++; const newNumber = kind === '-' ? null : newLine++;
    const hit = ref && (ref.side === 'old' ? oldNumber : newNumber) >= ref.start && (ref.side === 'old' ? oldNumber : newNumber) <= ref.end && (ref.side === 'old' ? oldNumber : newNumber) !== null;
    const row = document.createElement('div'); row.className = `diff-row ${kind === '+' ? 'addition' : kind === '-' ? 'deletion' : 'context'}${hit ? ' highlighted' : ''}`;
    row.append(text('span', oldNumber ?? '', 'line-number'), text('span', newNumber ?? '', 'line-number'), text('code', line, 'line-code')); lines.append(row); if (hit && !highlighted) highlighted = row;
  }
  return {lines, highlighted};
}
function buildCodeHeader(path) {
  const header = document.createElement('div'); header.className = 'code-path';
  header.append(text('span', path));
  const idx = changedFiles.findIndex(entry => entry.path === path);
  if (idx >= 0 && changedFiles.length > 1) {
    const nav = document.createElement('div'); nav.className = 'code-nav';
    nav.append(text('span', `${idx + 1} / ${changedFiles.length}`, 'code-index'));
    const prev = text('button', '← Prev', 'code-nav-btn'); prev.type = 'button'; prev.disabled = idx === 0;
    prev.addEventListener('click', () => { if (idx > 0) showCode(changedFiles[idx - 1].path); });
    const next = text('button', 'Next →', 'code-nav-btn'); next.type = 'button'; next.disabled = idx === changedFiles.length - 1;
    next.addEventListener('click', () => { if (idx + 1 < changedFiles.length) showCode(changedFiles[idx + 1].path); });
    nav.append(prev, next);
    header.append(nav);
  }
  return header;
}
async function showCode(path, ref) {
  const selection = ++codeSelection;
  const currentGeneration = generation;
  selectTab('code');
  for (const entry of changedFiles) entry.item.className = entry.path === path ? 'selected' : '';
  const panel = element('code-view'); panel.replaceChildren();
  panel.append(buildCodeHeader(path));
  if (!snapshotEvidence && !localEvidence) {
    const status = text('p', 'Loading local diff…', 'muted');
    panel.append(status);
    evidenceRequest ??= fetch('/api/evidence', {cache:'no-store'}).then(async response => {
      if (!response.ok) throw new Error('Could not load local diff evidence.');
      return response.json();
    });
    try {
      const evidence = await evidenceRequest;
      if (generation !== currentGeneration || selection !== codeSelection) return;
      localEvidence = evidence;
      panel.replaceChildren(buildCodeHeader(path));
    } catch (_) {
      if (generation === currentGeneration && selection === codeSelection) {
        evidenceRequest = null;
        status.textContent = 'Could not load the local diff. Select the file to retry.';
      }
      return;
    }
  }
  const evidence = snapshotEvidence || localEvidence;
  const file = evidence.files.find(entry => entry.path === path);
  if (!file) {
    const skipped = evidence.skipped?.find(entry => entry.path === path);
    panel.append(text('p', skipped ? `Diff unavailable: ${skipped.reason}.` : 'Diff unavailable. Refresh to capture the current changes.', 'muted'));
    return;
  }
  panel.append(text('p', `${file.type} · captured diff evidence`, 'code-meta'));
  const {lines, highlighted} = renderDiffExcerpt(file.excerpt, ref);
  panel.append(lines); highlighted?.scrollIntoView?.({block:'center'});
}
function citationButton(ref, label) {
  const button = text('button', label || `${ref.path} · ${ref.side} ${ref.start}–${ref.end}`, 'citation'); button.type = 'button';
  button.addEventListener('click', () => showCode(ref.path, ref)); return button;
}
async function refresh() {
  generation += 1;
  clearQuiz();
  if (requestController) requestController.abort();
  pending = null;
  codeSelection = 0;
  snapshotEvidence = null; localEvidence = null; evidenceRequest = null; changedFiles = []; fileGroups = [];
  selectTab('overview'); element('overview-empty').hidden = false; element('quiz-empty').hidden = false;
  element('consent-panel').hidden = true;
  element('explanation').hidden = true;
  clearGraph();
  element('cancel-request').hidden = true;
  element('explain').disabled = true;
  element('explain-status').textContent = generation === 1 ? 'Select a file to review its diff, then configure a provider to explain the changes.' : 'Changes refreshed. Previous explanation cleared.';
  const button = element('refresh');
  button.disabled = true;
  element('message').textContent = 'Analyzing changes…';
  element('files').replaceChildren();
  element('scope').hidden = true;
  for (const id of ['count', 'added', 'deleted']) element(id).textContent = '—';
  let loaded = false;
  try {
    const response = await fetch('/api/changes', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Analysis failed.');
    element('repository').textContent = `${data.repository.name || "Repository"} · ${data.repository.detached ? 'Detached HEAD ' : 'Branch '}${data.repository.branch}`;
    element('scope').textContent = data.scope;
    element('scope').hidden = false;
    element('count').textContent = data.total_files;
    element('added').textContent = `+${data.lines_added}`;
    element('deleted').textContent = `−${data.lines_deleted}`;
    const messages = [...data.warnings];
    if (!data.total_files) messages.unshift('No changes to display.');
    element('message').textContent = messages.join(' ');
    for (const file of data.files) {
      const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : 'root';
      if (!fileGroups.some(group => group.folder === folder)) { const heading = text('li', folder, 'folder-heading'); heading.setAttribute('aria-hidden', 'true'); element('files').append(heading); fileGroups.push({folder,heading}); }
      const item = document.createElement('li');
      const paths = document.createElement('div');
      paths.append(text('span', file.path, 'path'));
      if (file.previous_path) paths.append(text('span', ` from ${file.previous_path}`, 'previous'));
      const meta = document.createElement('div');
      meta.className = 'file-meta';
      meta.append(text('span', file.type, 'status'));
      const details = file.binary ? 'Binary' : file.lines_added === null || file.lines_deleted === null ? 'Stats unavailable' : `+${file.lines_added} / −${file.lines_deleted}`;
      meta.append(text('span', details, 'file-stats'));
      if (file.details) meta.append(text('span', file.details, 'file-stats'));
      item.append(paths, meta); item.setAttribute('role', 'button'); item.setAttribute('tabindex', '0');
      item.setAttribute('aria-label', `${file.path}, ${file.type}, ${details}`);
      item.addEventListener('click', () => showCode(file.path));
      item.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showCode(file.path); } });
      changedFiles.push({path:file.path,folder,item}); element('files').append(item);
    }
    loaded = data.total_files > 0;
  } catch (error) {
    element('repository').textContent = 'Repository unavailable';
    element('message').textContent = error.message || 'Unable to analyze this repository.';
  } finally { button.disabled = false; element('explain').disabled = !loaded; }
}
element('refresh').addEventListener('click', refresh);
const HARNESS_KEYS = {codex: 'codex', claude: 'claude', 'gemini-cli': 'gemini'};
const providers = {
  codex: ['', '', 'Codex CLI'],
  claude: ['', '', 'Claude Code'],
  'gemini-cli': ['', '', 'Gemini CLI'],
  groq: ['https://api.groq.com/openai/v1/chat/completions', 'openai/gpt-oss-120b', 'Groq'],
  openai: ['https://api.openai.com/v1/chat/completions', 'gpt-4.1-mini', 'OpenAI'],
  gemini: ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'gemini-2.5-flash', 'Gemini'],
  xai: ['https://api.x.ai/v1/responses', 'grok-3-mini', 'Grok'],
  ollama: ['http://127.0.0.1:11434/v1/chat/completions', 'qwen2.5-coder:7b', 'Ollama'],
  lmstudio: ['http://127.0.0.1:1234/v1/chat/completions', 'local-model', 'LM Studio']
};
const providerMemory = {};
let activeProviderChoice = null;
function getProviderMemory(choice) {
  if (!providerMemory[choice]) {
    const defaultModel = providers[choice] ? providers[choice][1] : '';
    providerMemory[choice] = {model: defaultModel, models: [], configured: false, verified: false, keySaved: false};
  }
  return providerMemory[choice];
}
function updateProviderBadge() {
  const badge = element('provider-badge');
  if (!activeProviderChoice || !providers[activeProviderChoice]) { badge.hidden = true; return; }
  const [,,name] = providers[activeProviderChoice];
  const mem = getProviderMemory(activeProviderChoice);
  const isHarness = Boolean(HARNESS_KEYS[activeProviderChoice]);
  const modelLabel = mem.model || (isHarness ? 'default' : '');
  const stateLabel = mem.verified ? 'verified' : 'configured, unverified';
  badge.textContent = `${name}${modelLabel ? ` · ${modelLabel}` : ''} (${stateLabel})`;
  badge.hidden = false;
}
function syncModelSelect(choice) {
  const mem = getProviderMemory(choice);
  const selectLabel = element('provider-model-select-label');
  const select = element('provider-model-select');
  if (!mem.models.length) {
    selectLabel.hidden = true;
    select.replaceChildren();
    return;
  }
  const children = [];
  for (const m of mem.models) {
    const opt = text('option', m);
    opt.value = m;
    children.push(opt);
  }
  const customOpt = text('option', 'Custom model ID…');
  customOpt.value = '__custom__';
  children.push(customOpt);
  select.replaceChildren(...children);
  select.value = mem.models.includes(mem.model) ? mem.model : '__custom__';
  selectLabel.hidden = false;
}
function showProviderFields() {
  const choice = element('provider-choice').value || 'codex';
  if (!providers[choice]) return;
  const [,,name] = providers[choice];
  const mem = getProviderMemory(choice);
  const isHarness = Boolean(HARNESS_KEYS[choice]);
  element('provider-model').value = mem.model;
  element('provider-model-label').hidden = false;
  element('provider-model').placeholder = isHarness ? `Use ${name} default (or custom ID)` : 'Enter model ID';
  const needsKey = !isHarness && !['ollama', 'lmstudio'].includes(choice);
  element('provider-key-label').hidden = !needsKey;
  element('provider-key').value = '';
  element('provider-key').placeholder = needsKey && mem.keySaved ? 'Saved for session (leave blank to keep)' : '';
  element('provider-discover').textContent = isHarness ? 'Check CLI' : 'Load models';
  syncModelSelect(choice);
  if (mem.configured) {
    const stateText = mem.verified ? 'verified' : 'configured (unverified until you load models or request an explanation)';
    element('provider-status').textContent = `${name} (${mem.model || 'default'}) is ${stateText}.`;
  } else {
    element('provider-status').textContent = isHarness
      ? `${name} uses your existing CLI login. Select Save settings to use this agent.`
      : `${name} settings are applied when you choose Save settings.`;
  }
}
async function discoverHarnesses() {
  const status = element('harness-status');
  try {
    const response = await fetch('/api/harnesses', {cache: 'no-store'});
    if (!response.ok) throw new Error('Discovery failed');
    const harnesses = await response.json();
    status.textContent = harnesses.map(h => {
      const displayName = h.display || h.name;
      if (!h.supported) return `${displayName}: ${h.installed ? 'installed' : 'not installed'} (integration planned)`;
      if (!h.installed) return `${displayName}: not installed (supported)`;
      let authInfo = '';
      if (h.auth === 'signed_in') authInfo = ', signed in';
      else if (h.auth === 'signed_out') authInfo = ', not signed in';
      return `${displayName}: installed${authInfo}, ready`;
    }).join(' · ');
  } catch (_) {
    status.textContent = 'Could not check installed harnesses. Refresh to try again.';
  }
}
element('provider-choice').addEventListener('change', showProviderFields);
element('provider-model-select').addEventListener('change', () => {
  const choice = element('provider-choice').value || 'codex';
  const mem = getProviderMemory(choice);
  const val = element('provider-model-select').value;
  if (val && val !== '__custom__') {
    mem.model = val;
    element('provider-model').value = val;
  }
});
element('provider-model').addEventListener('input', () => {
  const choice = element('provider-choice').value || 'codex';
  const mem = getProviderMemory(choice);
  mem.model = element('provider-model').value.trim();
  if (mem.models.length) {
    element('provider-model-select').value = mem.models.includes(mem.model) ? mem.model : '__custom__';
  }
});
showProviderFields();
discoverHarnesses();
element('provider-discover').addEventListener('click', async () => {
  const choice = element('provider-choice').value || 'codex';
  if (!providers[choice]) return;
  const [endpoint,,name] = providers[choice];
  const mem = getProviderMemory(choice);
  const isHarness = Boolean(HARNESS_KEYS[choice]);
  const discoverBtn = element('provider-discover');
  const connectBtn = element('provider-connect');
  const status = element('provider-status');
  discoverBtn.disabled = true;
  connectBtn.disabled = true;
  element('provider-choice').disabled = true;
  status.textContent = isHarness ? `Checking ${name} on PATH…` : `Querying available models from ${name}…`;
  try {
    const payload = isHarness ? {harness: HARNESS_KEYS[choice]} : {endpoint, api_key: element('provider-key').value};
    const res = await post('/api/provider/models', payload);
    element('provider-key').value = '';
    if (res.key_saved) {
      mem.keySaved = true;
      element('provider-key').placeholder = 'Saved for session (leave blank to keep)';
    }
    if (isHarness) {
      status.textContent = res.message || `${name} found on PATH.`;
      if (res.verified) {
        mem.verified = true;
        if (activeProviderChoice === choice) updateProviderBadge();
      }
      return;
    }
    const models = Array.isArray(res.models) ? res.models : [];
    mem.models = models;
    mem.verified = Boolean(res.verified);
    if (models.length > 0 && (!mem.model || !models.includes(mem.model))) {
      mem.model = models[0];
      element('provider-model').value = models[0];
    }
    syncModelSelect(choice);
    if (activeProviderChoice === choice) updateProviderBadge();
    status.textContent = models.length
      ? `Verified ${name} connection (${models.length} chat/code model${models.length === 1 ? '' : 's'} discovered). Choose a model and select Save settings.`
      : `Connected to ${name}, but no models were listed. Enter a model ID and select Save settings.`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    discoverBtn.disabled = false;
    connectBtn.disabled = false;
    element('provider-choice').disabled = false;
  }
});
element('provider-connect').addEventListener('click', async () => {
  const choice = element('provider-choice').value || 'codex';
  if (!providers[choice]) return;
  const [endpoint,,name] = providers[choice];
  const mem = getProviderMemory(choice);
  const isHarness = Boolean(HARNESS_KEYS[choice]);
  const model = element('provider-model').value.trim();
  const setup = isHarness ? {harness: HARNESS_KEYS[choice], model} : {endpoint, model, api_key: element('provider-key').value};
  const button = element('provider-connect');
  const status = element('provider-status');
  button.disabled = true;
  element('provider-choice').disabled = true;
  try {
    const res = await post('/api/provider', setup);
    element('provider-key').value = '';
    mem.model = model;
    mem.configured = true;
    mem.keySaved = Boolean(res.key_saved) || mem.keySaved;
    const modelInDiscovered = mem.models.length > 0 && mem.models.includes(model);
    mem.verified = Boolean(res.verified) && (!mem.models.length || modelInDiscovered);
    if (!isHarness && !['ollama', 'lmstudio'].includes(choice) && mem.keySaved) {
      element('provider-key').placeholder = 'Saved for session (leave blank to keep)';
    }
    activeProviderChoice = choice;
    updateProviderBadge();
    if (isHarness) {
      if (res.auth === 'signed_out') {
        status.textContent = `${name} found, but reports not logged in. ${res.sign_in_hint || 'Sign in via your terminal, then retry.'}`;
      } else {
        status.textContent = mem.verified
          ? `${name} found and signed in. Settings saved for this session.`
          : `${name} found. Settings saved for this session (unverified until you request an explanation).`;
      }
    } else if (mem.verified) {
      status.textContent = `${name} (${model}) settings saved for this session and verified against available models.`;
    } else {
      status.textContent = `${name} (${model}) settings saved for this session. The key and model are checked when you load models or request an explanation.`;
    }
    if (res.auth !== 'signed_out') {
      const setupHelp = element('setup-help');
      if (setupHelp) setupHelp.open = false;
      element('explain-status').textContent = 'Provider configured. Select Explain changes to review the diff evidence before sending.';
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
    element('provider-choice').disabled = false;
  }
});
async function post(url, data, signal) {
  const response = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data), signal});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
function addPreview(container, evidence) {
  container.replaceChildren();
  for (const file of evidence.files) {
    const detail = document.createElement('details');
    detail.append(text('summary', `${file.path} (${file.type})`));
    detail.append(renderDiffExcerpt(file.excerpt).lines);
    container.append(detail);
  }
}
function showExplanation(result) {
  const section = element('explanation');
  const container = element('explanation-content');
  container.replaceChildren();
  const e = result.explanation;
  snapshotEvidence = result.evidence; prepareQuiz(result); element('quiz-empty').hidden = true; element('overview-empty').hidden = true; selectTab('overview');
  element('snapshot').textContent = `${e.scope} · captured ${new Date(result.captured_at).toLocaleString()} · ${result.snapshot.slice(0, 12)}`;
  renderGraph(e.graph, result.evidence);
  container.append(text('p', e.summary, 'summary-text'));
  function group(title, findings) {
    container.append(text('h3', title));
    if (!findings.length) { container.append(text('p', 'No supported findings provided.', 'muted')); return; }
    for (const finding of findings) {
      const block = document.createElement('article');
      block.append(text('h4', finding.title), text('p', finding.explanation, 'muted'));
      for (const ref of finding.references) block.append(citationButton(ref));
      container.append(block);
    }
  }
  group('Key changes', e.changes);
  group('What this may affect', e.impacts);
  group('How it works · inferred connections', e.relationships);
  container.append(text('h3', 'Things to verify'));
  const list = document.createElement('ul');
  for (const item of [...e.uncertainties, ...e.limitations]) list.append(text('li', item));
  container.append(list);
  section.hidden = false;
}
async function sendExplanation(consent) {
  element('consent-panel').hidden = true;
  element('explain-status').textContent = 'Waiting for the AI provider…';
  element('cancel-request').hidden = false;
  const currentGeneration = generation;
  const token = pending.token;
  const controller = new AbortController();
  requestController = controller;
  try {
    const result = await post('/api/explain', {token, consent}, controller.signal);
    if (currentGeneration !== generation) return;
    pending = null;
    if (activeProviderChoice) {
      getProviderMemory(activeProviderChoice).verified = true;
      updateProviderBadge();
    }
    showExplanation(result);
    element('explain-status').textContent = 'Explanation ready. The provider for this request completed inference.';
  } catch (error) {
    if (currentGeneration === generation) {
      element('consent-panel').hidden = false;
      element('explain-status').textContent = error.name === 'AbortError' ? 'Request canceled.' : error.message;
    }
  } finally { if (currentGeneration === generation) { requestController = null; element('cancel-request').hidden = true; element('explain').disabled = false; } }
}
element('explain').addEventListener('click', async () => {
  element('explain').disabled = true;
  pending = null;
  element('consent-panel').hidden = true;
  clearQuiz();
  element('explanation').hidden = true;
  clearGraph('Preparing a new explanation. The previous change flow has been cleared.');
  element('consent').checked = false;
  element('explain-status').textContent = 'Collecting bounded diff evidence…';
  const currentGeneration = generation;
  try {
    const prepared = await post('/api/explain/prepare', {});
    if (currentGeneration !== generation) return;
    pending = prepared; snapshotEvidence = prepared.evidence;
    const isHarness = Boolean(pending.harness);
    element('consent-title').textContent = pending.local ? 'Review evidence for your local model server' : 'Review before sending';
    element('consent-label').hidden = pending.local;
    element('send-evidence').textContent = pending.local ? 'Explain locally' : (isHarness ? 'Send via CLI and explain' : 'Send and explain');
    element('privacy-info').textContent = pending.local
      ? `Provider: ${pending.endpoint} · Model: ${pending.model || 'local default'}. Evidence is sent only to your local loopback model server on this machine. Review the evidence before proceeding.`
      : isHarness
        ? `Provider: ${pending.endpoint} · Model: ${pending.model || 'CLI default'}. Sending will pass the selected file paths, diff excerpts, surrounding code and line references below to your local CLI, which transmits them to its upstream cloud AI service under your existing account. Review the evidence before consenting.`
        : `Provider: ${pending.endpoint} · Model: ${pending.model}. Sending will transmit the selected file paths, diff excerpts, surrounding code and line references below. The provider may retain this data. Review the evidence before consenting.`;
    addPreview(element('preview'), pending.evidence);
    element('skipped').textContent = pending.skipped.length ? `Skipped: ${pending.skipped.map((f) => `${f.path} (${f.reason})`).join(', ')}` : 'No files were skipped by the evidence filter.';
    element('consent-panel').hidden = false;
    element('explain-status').textContent = pending.local ? 'Review the evidence, then choose Explain locally.' : 'Consent required before sending code to the AI provider.';
  } catch (error) {
    if (currentGeneration === generation) {
      element('explain-status').textContent = error.message;
      element('explain').disabled = false;
      if (!activeProviderChoice || /not configured|No AI provider/i.test(error.message || '')) {
        const setupHelp = element('setup-help');
        if (setupHelp) setupHelp.open = true;
      }
    }
  }
});
element('send-evidence').addEventListener('click', () => {
  if (!pending) { element('explain-status').textContent = 'No prepared evidence; choose Explain changes again.'; return; }
  if (!pending.local && !element('consent').checked) { element('explain-status').textContent = 'Please check the consent box before sending.'; return; }
  sendExplanation(!pending.local && element('consent').checked);
});
element('cancel-consent').addEventListener('click', () => { pending = null; element('consent-panel').hidden = true; element('explain-status').textContent = 'Canceled; no evidence was sent.'; element('explain').disabled = false; });
element('cancel-request').addEventListener('click', () => requestController?.abort());

element('graph-fit').addEventListener('click', () => graphZoom(0));
element('graph-minus').addEventListener('click', () => graphZoom(-0.2));
element('graph-plus').addEventListener('click', () => graphZoom(0.2));

element('quiz-start').addEventListener('click', () => startQuiz());
element('quiz-generate').addEventListener('click', requestQuiz);
element('quiz-confirm').addEventListener('click', () => generateQuiz(element('quiz-consent').checked));
element('quiz-cancel-consent').addEventListener('click', () => {
  element('quiz-consent-panel').hidden = true;
  element('quiz-status').textContent = 'Quiz generation canceled. No evidence was sent.';
});
element('quiz-cancel-request').addEventListener('click', () => quizRequestController?.abort());
refresh();
