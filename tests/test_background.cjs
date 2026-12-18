const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const C = require("../extension/catalog.js");
const {designer} = require("./fixture.json");
const zip = fs.readFileSync(require.resolve("./fixture.seform")).toString("base64");

function harness({allow=true, bad=false, noEntity=false, outside=false}={}) {
  const registered = [], calls = [], events = {}, records = {};
  let now = 1000000;
  const revision = "rev_teste_001";
  const origin = "https://intranet.example";
  const env = {
    SEACatalog:C, importScripts(){}, console:{warn(){}}, URL, Date:{now:()=>now},
    Uint8Array, atob, Map, Number,
    chrome:{
      action:{onClicked:{addListener:f=>events.click=f},setBadgeText:async()=>{},setTitle:async()=>{}},
      permissions:{request:async p=>{calls.push(["permission",p]);return allow;},contains:async()=>allow,onRemoved:{addListener:f=>events.removed=f}},
      storage:{session:{
        get:async key=>key===null?structuredClone(records):{[key]:structuredClone(records[key])},
        set:async entries=>Object.assign(records,structuredClone(entries)),
        remove:async keys=>keys.forEach(key=>delete records[key]),
        clear:async()=>Object.keys(records).forEach(key=>delete records[key])
      }},
      scripting:{
        getRegisteredContentScripts:async({ids}={})=>registered.filter(x=>!ids||ids.includes(x.id)),
        registerContentScripts:async list=>registered.push(...list),
        unregisterContentScripts:async()=>{},
        executeScript:async o=>{
          calls.push(["execute",o]);
          if(o.world==="MAIN")return [{result:noEntity?{designer,entity:"",encoded:"",error:"OID ausente"}:{designer,entity:bad?"outra_entidade":"ent_teste_001",encoded:zip,error:""}}];
          if(o.func)return outside?[]:[{frameId:2,result:{revision,origin,direct:true}}];
          return [];
        }
      },
      tabs:{sendMessage:async()=>{}},
      runtime:{onMessage:{addListener:f=>events.message=f}}
    }
  };
  vm.createContext(env);
  vm.runInContext(fs.readFileSync(require.resolve("../extension/background.js"),"utf8"),env);
  const tab={id:1,url:origin+"/se/"};
  const sender={tab,frameId:2,url:origin+"/se/generic/gn_editor/1.0/editor_frame.php"};
  const request=(rev=revision, other=sender)=>new Promise(resolve=>events.message({type:"se-auto-metadata",revision:rev},other,resolve));
  const captures=()=>calls.filter(x=>x[0]==="execute"&&x[1].world==="MAIN").length;
  const click=async()=>{await events.click(tab);};
  return {calls,registered,events,request,tab,sender,captures,click,records,env,advance:ms=>now+=ms};
}
test("abrir regra não inicia export; ação explícita autoriza e captura",async()=>{
  const h=harness();
  assert.equal((await h.request()).ok,false);
  assert.equal(h.captures(),0);
  await h.click();
  assert.deepEqual(Array.from(h.calls[0][1].origins),["https://intranet.example/*"]);
  assert.equal(h.registered.length,1);
  assert.equal(h.captures(),1);
  assert.equal((await h.request()).catalog.fields.length,3);
});
test("mesma revisão, vários frames e outra aba reutilizam cache sem captura",async()=>{
  const h=harness();await h.click();
  const [a,b,c]=await Promise.all([h.request(),h.request(),h.request(undefined,{...h.sender,tab:{id:9,url:h.tab.url}})]);
  assert.ok(a.ok&&b.ok&&c.ok);
  assert.equal(h.captures(),1);
  assert.equal((await h.request("outra_revisao")).ok,false);
  assert.equal(h.captures(),1);
});
test("cliques seguidos não repetem captura; depois de 1 minuto atualiza manualmente",async()=>{
  const h=harness();await h.click();await h.click();
  assert.equal(h.captures(),1);
  h.advance(60001);await h.click();
  assert.equal(h.captures(),2);
});
test("expiração de 20 minutos não inicia uma nova captura",async()=>{
  const h=harness();await h.click();
  h.advance(1200001);
  assert.equal((await h.request()).ok,false);
  assert.equal(h.captures(),1);
  await h.click();
  assert.equal((await h.request()).ok,true);
  assert.equal(h.captures(),2);
});
test("sem permissão ou fora do editor, não captura",async()=>{
  for(const opts of [{allow:false},{outside:true}]){
    const h=harness(opts);await h.click();
    assert.equal(h.captures(),0);
    assert.equal((await h.request()).ok,false);
  }
});
test("revogação elimina catálogo em memória",async()=>{
  const h=harness();await h.click();await h.events.removed({origins:["https://intranet.example/*"]});
  assert.deepEqual(Object.keys(h.records),[]);
  assert.equal((await h.request()).ok,false);
  assert.equal(h.captures(),1);
});
test("export divergente e ausência de OID não inventam colunas",async()=>{
  for(const params of [{bad:true},{noEntity:true}]){
    const h=harness(params);await h.click();
    const r=await h.request();
    assert.ok(r.ok);
    assert.equal(r.catalog.fields.length,0);
    assert.equal(r.catalog.groups.length,2);
  }
});

test("captura real: uma exportação quando a entidade já é conhecida",async()=>{
  const {env}=harness();
  const requests=[];
  const origin="https://intranet.example";
  const location=new URL(origin+"/se/generic/gn_editor/1.0/editor_frame.php?classname=formeditor&oidrevisionform=rev_teste_001&oidentity=ent_teste_001");
  const document={querySelector:()=>null,querySelectorAll:()=>[]};
  const window={location,document,frames:[],opener:null};
  window.parent=window.top=window;
  Object.assign(env,{location,document,window,URLSearchParams,AbortSignal,btoa,fetch:async (url,init)=>{
    requests.push({url:String(url),method:init.method,body:init.body});
    return new Response(Buffer.from(zip,"base64"));
  }});
  const r=await vm.runInContext('acquire("rev_teste_001","https://intranet.example")',env);
  assert.equal(requests.length,1);
  assert.equal(requests[0].method,"POST");
  assert.equal(r.encoded,zip);
});
test("captura real: descoberta uma vez, sem retry se falhar",async()=>{
  const {env}=harness();
  const requests=[];
  const location=new URL("https://intranet.example/se/generic/gn_editor/1.0/editor_frame.php?classname=formeditor&oidrevisionform=rev_teste_001");
  const document={querySelector:()=>null,querySelectorAll:()=>[]};
  const window={location,document,frames:[],opener:null};
  window.parent=window.top=window;
  Object.assign(env,{location,document,window,URLSearchParams,AbortSignal,btoa,fetch:async (url)=>{
    requests.push(String(url));return new Response("",{status:503});
  }});
  const r=await vm.runInContext('acquire("rev_teste_001","https://intranet.example")',env);
  assert.equal(requests.length,1);
  assert.match(requests[0],/form_main_frame/);
  assert.match(r.error,/503/);
  assert.equal(r.encoded,"");
});

test("loaded SEFORM schema is projected locally, no exports or discovery requests",async()=>{
  const {env}=harness(),requests=[];
  const origin="https://intranet.example",revision="rev_teste_001";
  const location=new URL(origin+"/se/generic/gn_editor/2.0/editor_frame.php?classname=formeditor&oidrevisionform="+revision);
  const document={querySelector:()=>null,querySelectorAll:()=>[]};
  const form=structuredClone(require("./fixture.json").export.form);
  Object.assign(form.itemList.g1,{vlposx:"0",vlposy:"0",vlwidth:"300",vlheight:"200"});
  Object.assign(form.itemList.f1,{vlposx:"10",vlposy:"20",vlwidth:"100",vlheight:"20",fgrequired:"1",unrelated:"never captured"});
  const window={location,document,frames:[],opener:null,data:{form}};
  window.parent=window.top=window;
  Object.assign(env,{location,document,window,URLSearchParams,AbortSignal,btoa,fetch:async(...args)=>{requests.push(args);throw Error("unexpected request");}});
  const data=await vm.runInContext('acquire("rev_teste_001","https://intranet.example")',env);
  assert.equal(requests.length,0);assert.equal(data.form.form.itemList.f1.fgrequired,"1");
  assert.equal(data.form.form.itemList.f1.unrelated,undefined);assert.equal(data.encoded,"");
  env.payload=data;
  const cat=await vm.runInContext('normalize(payload,"rev_teste_001")',env);
  assert.equal(cat.fields.find(f=>f.column==="parecer")?.required,true);
});
test("capture preserves geometric and required flags from designer, including booleans",async()=>{
  const {env}=harness(),requests=[];
  const origin="https://intranet.example",location=new URL(origin+"/se/generic/gn_editor/1.0/editor_frame.php?classname=formeditor&oidrevisionform=rev_teste_001&oidentity=ent_teste_001");
  const document={querySelector:()=>null,querySelectorAll:()=>[]};
  const items=structuredClone(designer.items);
  Object.assign(items[0],{cafeX:0,cafeY:0,cafeWidth:300,cafeHeight:200});
  Object.assign(items[2],{cafeX:10,cafeY:10,cafeWidth:100,cafeHeight:20,cafeRequired:true});
  const window={location,document,frames:[],opener:null,cafeItems:items};window.parent=window.top=window;
  Object.assign(env,{location,document,window,URLSearchParams,AbortSignal,btoa,fetch:async(...args)=>{requests.push(args);return new Response(Buffer.from(zip,"base64"));}});
  const data=await vm.runInContext('acquire("rev_teste_001","https://intranet.example")',env);
  assert.equal(requests.length,1);assert.equal(data.designer.items[2].cafeRequired,true);
  env.payload=data;
  const c=await vm.runInContext('normalize(payload,"rev_teste_001")',env);
  assert.ok(c.groupFields.find(f=>f.column==="parecer")?.parents.includes("fdCadastro"));
});
