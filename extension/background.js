importScripts("catalog.js");

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const CACHE_MS = 20 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const MAX_CATALOGS = 8;
const active = new Set();
const inflight = new Map();
const originBudget = new Map();

const originPattern = url => "https://" + url.hostname + "/*";
const registryId = host => "seauto-" + host.replace(/[^A-Za-z0-9_-]/g, "_") + "-" +
  [...host].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 0).toString(16);
const cacheKey = (origin, revision) => "catalog:autocomplete:v1:" + origin + "|" + revision;

// Permissão persistente por domínio
async function registerHost(pattern) {
  const url = new URL(pattern.replace(/\*$/, ""));
  const id = registryId(url.hostname);
  const config = {id, matches: [pattern], js: ["language.js", "autocomplete.js"],
    allFrames: true, runAt: "document_idle", persistAcrossSessions: true};
  const existing = await chrome.scripting.getRegisteredContentScripts({ids: [id]});
  if (!existing.length) {
    try { await chrome.scripting.registerContentScripts([config]); }
    catch (error) { if (!(await chrome.scripting.getRegisteredContentScripts({ids: [id]})).length) throw error; }
  }
}

async function restoreHosts() {
  const {origins = []} = await chrome.permissions.getAll();
  for (const pattern of origins) {
    if (!/^https:\/\/[^/\s*]+\/\*$/.test(pattern)) continue;
    try { await registerHost(pattern); } catch (error) { console.warn("[SEAutocomplete]", error.message); }
  }
}
chrome.runtime.onInstalled?.addListener(restoreHosts);
chrome.runtime.onStartup?.addListener(restoreHosts);

chrome.action.onClicked.addListener(tab => {
  if (!tab.id || !tab.url || active.has(tab.id)) return;
  const url = new URL(tab.url);
  if (url.protocol !== "https:") return;
  active.add(tab.id);
  return activate(tab, url).catch(error => {
    console.warn("[SEAutocomplete]", error.message);
    return badge(tab.id, "ERR", error.message);
  }).finally(() => active.delete(tab.id));
});

async function activate(tab, url) {
  const pattern = originPattern(url);
  // request() precisa do gesto original; permissões já concedidas não abrem outro diálogo.
  if (!await chrome.permissions.request({origins: [pattern]})) {
    await badge(tab.id, "OFF", "Domínio não autorizado.");
    return;
  }

  await registerHost(pattern);
  const target = {tabId: tab.id, allFrames: true};
  await chrome.scripting.executeScript({target, files: ["language.js", "autocomplete.js"]});
  const frames = await chrome.scripting.executeScript({
    target, func: () => globalThis.SEAutocomplete?.context() || null
  });
  const editors = frames.filter(f => f.result?.origin === url.origin && ID.test(f.result.revision));
  const revisions = new Set(editors.map(f => f.result.revision));
  if (revisions.size !== 1) {
    await badge(tab.id, "ON", "Domínio autorizado. Abra uma regra para ativar o autocomplete.");
    return;
  }

  const frame = editors.find(f => f.result.direct) || editors[0];
  await capture(tab.id, frame.frameId, url.origin, frame.result.revision, true);
  await notify(tab.id, frame.result.revision);
}

// Captura única por revisão; consultas simultâneas aguardam a mesma promise.
function capture(tabId, frameId, origin, revision, manual = false) {
  const key = cacheKey(origin, revision);
  if (inflight.has(key)) return inflight.get(key);
  const task = captureOnce(tabId, frameId, origin, revision, manual).finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

async function captureOnce(tabId, frameId, origin, revision, manual) {
  const key = cacheKey(origin, revision), pattern = originPattern(new URL(origin));
  const current = await readCache(key), now = Date.now();
  if (!manual && current?.catalog && current.expiresAt > now) return current;
  if (current && now - current.attempt < COOLDOWN_MS) {
    if (current.catalog && current.expiresAt > now) return current;
    throw new Error("Aguarde um minuto entre capturas.");
  }

  if (!await chrome.permissions.contains({origins: [pattern]})) throw new Error("Domínio não autorizado.");
  await chrome.storage.session.set({[key]: {...current, attempt: now}});
  await trimCache();
  // Um orçamento de descoberta/exportação por origem a cada minuto; outras revisões tentam somente a fonte local.
  const budgetKey = "budget:" + origin;
  const persisted = (await chrome.storage.session.get(budgetKey))[budgetKey] || 0;
  const last = Math.max(persisted, originBudget.get(origin) || 0);
  const network = now - last >= COOLDOWN_MS;
  if (network) {
    originBudget.set(origin, now);
    await chrome.storage.session.set({[budgetKey]: now});
  }
  await badge(tabId, "...", network ? "Carregando contexto." : "Consultando metadados locais.");
  try {
    const [result] = await chrome.scripting.executeScript({
      target: {tabId, frameIds: [frameId]}, world: "MAIN",
      func: acquire, args: [revision, origin, network]
    });
    const catalog = await normalize(result?.result, revision);
    if (!await chrome.permissions.contains({origins: [pattern]})) throw new Error("Permissão revogada.");
    const record = {attempt: Date.now(), expiresAt: Date.now() + CACHE_MS, catalog};
    await chrome.storage.session.set({[key]: record});
    await trimCache();
    await badge(tabId, catalog.fields.length ? "OK" : "PAR",
      catalog.groups.length+" fieldsets, "+catalog.fields.length+" campos. Cache: 20 minutos.");
    return record;
  } catch (error) {
    await badge(tabId, "PAR", "Metadados indisponíveis. Funções estáticas continuam disponíveis.");
    throw error;
  }
}

chrome.permissions.onRemoved.addListener(async p => {
  const removed = new Set(p.origins || []);
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const ids = scripts.filter(x => x.id.startsWith("seauto-") &&
    x.matches?.some(m => removed.has(m))).map(x => x.id);
  if (ids.length) await chrome.scripting.unregisterContentScripts({ids});
  originBudget.clear();
  await chrome.storage.session.clear();
});

async function badge(tabId, text, title) {
  await chrome.action.setBadgeText({tabId, text});
  await chrome.action.setTitle({tabId, title});
}

async function notify(tabId, revision) {
  await chrome.tabs.sendMessage(tabId, {type: "se-auto-refresh", revision}).catch(() => {});
}

// Cache de sessão
async function readCache(key) {
  return (await chrome.storage.session.get(key))[key];
}

async function trimCache() {
  const records = Object.entries(await chrome.storage.session.get(null))
    .filter(([key]) => key.startsWith("catalog:"))
    .sort((a, b) => b[1].attempt - a[1].attempt);
  const expired = records.filter(([, value], i) => i >= MAX_CATALOGS ||
    ((value.expiresAt || 0) <= Date.now() && Date.now() - value.attempt >= COOLDOWN_MS));
  if (expired.length) await chrome.storage.session.remove(expired.map(([key]) => key));
}

async function lookup(msg, sender) {
  if (!sender.tab?.id || !Number.isInteger(sender.frameId) || !ID.test(msg.revision)) throw new Error("Contexto inválido.");
  const url = new URL(sender.url);
  if (url.protocol !== "https:" ||
    !await chrome.permissions.contains({origins: [originPattern(url)]})) {
    throw new Error("Domínio não autorizado.");
  }
  let record = await readCache(cacheKey(url.origin, msg.revision));
  if (!record?.catalog || record.expiresAt <= Date.now()) {
    const [check] = await chrome.scripting.executeScript({
      target: {tabId: sender.tab.id, frameIds: [sender.frameId]}, func: () => globalThis.SEAutocomplete?.context() || null
    });
    if (check?.result?.origin !== url.origin || check.result.revision !== msg.revision)
      throw new Error("Contexto da regra não confirmado.");
    record = await capture(sender.tab.id, sender.frameId, url.origin, msg.revision);
  }
  return {catalog: record.catalog, expiresAt: record.expiresAt};
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "se-auto-metadata") return;
  lookup(msg, sender).then(
    data => reply({ok: true, ...data}),
    error => reply({ok: false, error: error.message})
  );
  return true;
});

// Captura do formulário
async function acquire(revision, expectedOrigin, network = true) {
  const origin = location.origin;
  if (origin !== expectedOrigin) throw new Error("Origem divergente.");

  const valid = x => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x);
  const names = ["oidentity", "oidentityform"];
  const keys = ["oid", "idstruct", "nmlabel", "cafeName", "fgtype", "oidattributemodel", "oidreference",
    "oidattmodeltoview","fgrequired","fghidden","vlposx","vlposy","vlwidth","vlheight",
    "cafeX","cafeY","cafeWidth","cafeHeight","cafeRequired","cafeHidden"];
  const own = (obj,key)=>Object.getOwnPropertyDescriptor(obj||{},key)?.value;
  const take = (obj,fields)=>Object.fromEntries(fields.filter(k=>["string","number","boolean"].includes(typeof obj?.[k])).map(k=>[k,typeof obj[k]==="boolean"?obj[k]:String(obj[k]).slice(0,256)]));
  const project = (obj,fields)=>Object.fromEntries(Object.entries(obj||{}).map(([k,v])=>[k,take(v,fields)]));
  const visited = new Set();
  const queue = [];
  const candidates = new Set();
  const designers = [],forms = [],seenForms=new Set(),processes=[],seenProcesses=new Set();
  const add = frame => {
    if (frame && !visited.has(frame) && !queue.includes(frame) && queue.length < 100) queue.push(frame);
  };
  const addEntity = value => {
    if (valid(value)) candidates.add(value);
  };

  function revOf(frame) {
    try {
      for (let i = 0; i < 15; i++) {
        if (frame.location.origin !== origin) return "";
        const url = new URL(frame.location.href);
        const id = [...url.searchParams].find(([key]) => key.toLowerCase() === "oidrevisionform")?.[1] ||
          frame.document.querySelector('input[name="oidrevisionform"]')?.value || "";
        if (valid(id)) return id;
        if (frame === frame.parent) break;
        frame = frame.parent;
      }
    } catch {}
    return "";
  }

  function discover(frame) {
    if (revOf(frame) !== revision) return;
    const url = new URL(frame.location.href);
    for (const name of names) {
      addEntity(url.searchParams.get(name));
      addEntity(frame.document.querySelector('input[name="' + name + '"]')?.value);
      addEntity(frame[name]);
    }
    // A full export-schema object, if already loaded, avoids a server export.
    const form=own(own(frame,"data"),"form")||own(frame,"form");
    if(form&&!seenForms.has(form)){
      seenForms.add(form);
      const versions=Object.values(form.formData||{}),entity=String(form.oidentity||"");
      if(versions.length===1&&String(versions[0]?.oid)===revision&&valid(entity)&&form.entityList?.[entity]?.idname&&
        form.itemList&&form.AttListData&&[form.itemList,form.AttListData,form.referenceList||{}].every(x=>Object.keys(x).length<=10000)){
        addEntity(entity);
        forms.push({form:{formData:{[revision]:{oid:revision}},oidentity:entity,entityList:{[entity]:take(form.entityList[entity],["idname"])},
          itemList:project(form.itemList,keys),AttListData:project(form.AttListData,["oidattrmodel","idname"]),
          referenceList:project(form.referenceList,["oid","idname"])}});
      }
    }
    const pack=own(own(frame,"data"),"PROCESS");
    if(Array.isArray(pack)&&pack.length<=100)for(const p of pack){
      if(seenProcesses.has(p))continue;seenProcesses.add(p);
      const assocs=Object.values(p?.formAssocList||{}),items=Object.values(p?.itemList||{});
      if(assocs.length>10000||items.length>10000||!assocs.some(a=>Array.isArray(a)&&a.some(x=>String(x?.oidrevisionform)===revision)))continue;
      const activities=items.filter(x=>String(x?.fgtype)==="1"&&String(x?.activitytype||"")!=="1").map(x=>{
        const a=p.activityList?.[String(x.cdactivity)];
        return {id:String(a?.idactivity||"").slice(0,128),name:String(a?.nmactivity||"").slice(0,256)};
      }).filter(a=>a.id&&a.name);
      if(activities.length)processes.push(activities);
    }
    const list = frame === window && typeof cafeItems !== "undefined" ? cafeItems : frame.cafeItems;
    if (!Array.isArray(list)) return;

    if(list.length>10000)return;
    const items = list.filter(x=>x?.cafeClass==="cafeItem").map(item=>take(item,keys));
    if (items.length) designers.push(items);
  }

  if (revOf(window) !== revision) throw new Error("A revisão aberta mudou.");
  add(window);
  add(window.top);
  add(window.opener);

  while (queue.length && visited.size < 100) {
    const frame = queue.shift();
    visited.add(frame);
    try {
      if (frame.location.origin !== origin) continue;
      discover(frame);
      if (/gn_defaultframe|form_frame/i.test(frame.location.pathname + "?" + frame.location.search)) {
        for (const row of frame.document.querySelectorAll("tr[value]")) {
          const [id, entity] = (row.getAttribute("value") || "").split(";");
          if (id === revision) addEntity(entity);
        }
      }
      add(frame.parent);
      add(frame.opener);
      for (let i = 0; i < Math.min(frame.frames.length, 50); i++) add(frame.frames[i]);
    } catch {}
  }

  let error = "";
  if (network && !candidates.size) {
    try {
      const url = new URL("/se/form/efms_form_ribbon/form_main_frame.php", origin);
      url.search = new URLSearchParams({action: "2", oidrevisionform: revision, fgresponsiveform: "0", cdprod: "49"});
      const response = await fetch(url, {
        credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("Descoberta HTTP " + response.status);
      const html = await response.text();
      if (html.length > 4 * 1024 * 1024) throw new Error("Página de descoberta excede o limite.");
      const template = document.createElement("template");
      template.innerHTML = html;
      const doc = template.content;

      for (const name of names) {
        for (const input of doc.querySelectorAll('input[name="' + name + '"]')) addEntity(input.value);
        for (const el of doc.querySelectorAll("[src],[href],[action]")) {
          const raw = el.getAttribute("src") || el.getAttribute("href") || el.getAttribute("action");
          try {
            const link = new URL(raw, url);
            if (link.origin === origin && link.searchParams.get("oidrevisionform") === revision) {
              addEntity(link.searchParams.get(name));
            }
          } catch {}
        }
      }
    } catch (err) {
      error = err.message;
    }
  }

  if (candidates.size > 1) throw new Error("Entidades divergentes para a revisão; captura cancelada.");
  const entity = [...candidates][0] || "";
  const designer = designers.length === 1 ? {revision, entity, items: designers[0]} : null;
  let encoded = "";
  const form = forms.length===1?forms[0]:null;

  if (network && entity && !form) {
    try {
      if (revOf(window) !== revision) throw new Error("A revisão aberta mudou.");
      const response = await fetch(new URL("/se/form/efms_export/export_form.php", origin), {
        method: "POST",
        body: new URLSearchParams({oidrevisionform: revision, oidentity: entity}),
        credentials: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw new Error("Export HTTP " + response.status);

      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 32 * 1024 * 1024) throw new Error("Export excede 32 MiB.");
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }

      const parts = [];
      for (const chunk of chunks) {
        for (let i = 0; i < chunk.length; i += 8192) {
          parts.push(String.fromCharCode(...chunk.subarray(i, i + 8192)));
        }
      }
      encoded = btoa(parts.join(""));
    } catch (err) {
      error = err.message;
    }
  } else if(!network && !form) {
    error = "Somente metadados locais; aguarde o intervalo ou atualize manualmente.";
  } else if(!entity) {
    error = error || "OID da entidade não encontrado.";
  }

  if (designers.length > 1) error += (error ? " " : "") + "Mais de um designer; cafeItems não combinado.";
  return {entity, designer, encoded, form, error,activities:processes.length===1?processes[0]:[]};
}

// Normalização do catálogo
async function normalize(data, revision) {
  if (!data) throw new Error("Captura não retornada.");
  let exported = null;
  let designer = null;
  const warnings = [data.error].filter(Boolean);

  if (data.encoded||data.form) {
    try {
      const doc=data.form||await SEACatalog.decodeSeform(Uint8Array.from(atob(data.encoded), c => c.charCodeAt(0)).buffer);
      exported = SEACatalog.normalizeExport(doc);
      if (exported.revision !== revision || exported.entity !== data.entity) {
        throw new Error("Export não corresponde ao contexto.");
      }
    } catch (error) {
      exported = null;
      warnings.push(error.message);
    }
  }

  if (data.designer) designer = SEACatalog.normalizeDesigner(data.designer);
  if (!exported && !designer) throw new Error(warnings.join(" ") || "Nenhuma fonte estrutural encontrada.");
  const catalog = SEACatalog.catalog(SEACatalog.reconcile(exported, designer));
  catalog.warnings.push(...warnings);
  const activities=data.activities||[],counts=new Map();
  for(const a of activities)counts.set(a.id,(counts.get(a.id)||0)+1);
  catalog.activities=activities.filter(a=>counts.get(a.id)===1);
  if (catalog.revision !== revision) throw new Error("Catálogo de outra revisão.");
  return catalog;
}
