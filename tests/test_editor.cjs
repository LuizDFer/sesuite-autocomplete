const {test}=require("node:test"),a=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),L=require("../extension/language.js");
const source=fs.readFileSync(require.resolve("../extension/autocomplete.js"),"utf8");
const cat={revision:"r",table:"t",groups:[{id:"fdValidacao",label:"Validação"}],graphics:[{id:"fdValidacao",type:"7"}],fields:[{column:"executor",id:"iptExecutor",type:"3",label:"Executor"},{column:"data",type:"14",label:"Data"}]};
function harness({url="https://example.test/se/generic/gn_editor/2.0/editor.php?ClassName=FORMEDITOR&oidrevisionform=r",dark=true}={}){
  let queue=[],calls=[],listeners={},notification,winListeners={};
  class Element{
    constructor(tag){this.tagName=tag;this.style={};this.dataset={};this.children=[];this.isConnected=true;this.textContent="";}
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=[...items];}
    setAttribute(k,v){this[k]=v;}
    getBoundingClientRect(){return {left:0,top:0,right:900,bottom:200,width:900,height:18};}
  }
  class Textarea extends Element{
    constructor(id){super("textarea");this.id=this.name=id;this.clientWidth=1400;this.clientHeight=300;this.clientLeft=1;this.clientTop=1;this.scrollLeft=0;this.scrollTop=0;this.wrap="off";this.maxLength=-1;this.set("");}
    set(v,p=v.length){this.value=v;this.selectionStart=this.selectionEnd=p;}
    setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}
    setRangeText(v,a,b){this.set(this.value.slice(0,a)+v+this.value.slice(b),a+v.length);}
    dispatchEvent(e){listeners[e.type]?.forEach(f=>f(e));}
    getClientRects(){return [1];}closest(){return null;}
  }
  const root=new Element("html"),el=new Textarea("preEditor_tx"),other=new Textarea("descricao");
  const doc={documentElement:root,activeElement:el,querySelector:()=>null,querySelectorAll:()=>[el,other],createElement:t=>new Element(t),createTextNode:t=>({textContent:t}),execCommand:()=>false,addEventListener:(k,f)=>(listeners[k]||=[]).push(f)};
  const win={location:{href:url},document:doc,addEventListener:(k,f)=>winListeners[k]=f};win.parent=win;
  const css={visibility:"visible",fontFamily:"monospace",fontSize:"14px",lineHeight:"18px",backgroundColor:dark?"#282a36":"#fff",color:dark?"#f8f8f2":"#222",whiteSpace:"pre",overflowWrap:"normal",colorScheme:dark?"dark":"light"};
  const env={SELanguage:L,window:win,document:doc,URL,HTMLTextAreaElement:Textarea,Event:class{constructor(type){this.type=type}},getComputedStyle:()=>css,requestAnimationFrame:f=>{queue.push(f);return queue.length},chrome:{runtime:{onMessage:{addListener:f=>notification=f},sendMessage:async m=>{calls.push(m);return {ok:true,catalog:cat,expiresAt:Date.now()+1200000}}}}};
  vm.createContext(env);vm.runInContext(source,env);
  const flush=async()=>{await Promise.resolve();await Promise.resolve();for(let i=0;queue.length&&i<10;i++){const a=queue;queue=[];a.forEach(f=>f());await Promise.resolve();}};
  const emit=(event,extra={})=>{const e={type:event,target:doc.activeElement,...extra};listeners[event]?.forEach(f=>f(e));return e;};
  const key=k=>emit("keydown",{key:k,preventDefault(){this.prevented=true},stopImmediatePropagation(){}});
  const ghost=()=>root.children.find(x=>Object.hasOwn(x.dataset,"seautoGhost"));
  const label=()=>ghost()?.children[1]?.textContent;
  const code=()=>ghost()?.children[0]?.children[0]?.textContent;
  const write=async(v,p=v.length)=>{el.set(v,p);emit("input");await flush();};
  return {el,other,doc,calls,flush,emit,key,ghost,label,code,write};
}
test("native editor: arrows cycle ghost variants, right accepts, Tab stays native",async()=>{
  const h=harness();await h.flush();
  const line="x = ACAOGRUPO('fdValidacao';'';'')",pos=line.indexOf("''")+1;
  await h.write(line,pos);a.equal(h.el.value,line);
  a.equal(h.code(),"Exibir,Habilitar,Recarregar");a.match(h.label(),/Exibir para edição/);
  a.ok(h.key("ArrowDown").prevented);a.match(h.label(),/somente leitura/);
  a.ok(h.key("ArrowRight").prevented);await h.flush();
  a.match(h.el.value,/Desabilitar,Não requerido,Exibir,Recarregar/);
  a.equal(h.key("Tab").prevented,undefined);
  a.equal(h.calls.length,1);
});
test("Enter/Escape remove ghost and no stray insert; description field untouched",async()=>{
  const h=harness();await h.flush();await h.write("x = ACAOG");
  a.equal(h.ghost().style.display,"block");h.key("Escape");
  a.equal(h.ghost().style.display,"none");await h.flush();a.equal(h.key("ArrowRight").prevented,undefined);
  await h.write("x = ACAO");h.key("Enter");a.equal(h.ghost().style.display,"none");
  await h.write("x = ACAO\n");a.equal(h.ghost().style.display,"none");
  h.doc.activeElement=h.other;h.other.set("ACAO");h.emit("input");await h.flush();
  a.equal(h.key("ArrowRight").prevented,undefined);a.equal(h.other.value,"ACAO");
});
test("ACAO field intent ghost is a label, no panel; preserves native content until acceptance",async()=>{
  const h=harness();await h.flush();const line="x = ACAO('executor';'';'';'';'';'';'';'';'')";
  await h.write(line,line.indexOf("executor")+8);
  a.equal(h.code(),"");a.match(h.label(),/Exibir para edição/);
  a.equal(h.el.value,line);h.key("ArrowDown");h.key("ArrowDown");a.match(h.label(),/obrigatório/);
  h.key("ArrowRight");await h.flush();
  a.equal(h.el.value,"x = ACAO('executor';'';'executor';'';'executor';'';'';'executor';'')");
});
test("outside recognized editor, no metadata lookup or input interception",async()=>{
  const h=harness({url:"https://example.test/other"});await h.flush();await h.write("ACAO");
  a.equal(h.calls.length,0);a.equal(h.key("ArrowRight").prevented,undefined);a.equal(h.ghost(),undefined);
});
test("dark and light use native background for delimiter-only ghost projection",async()=>{
  for(const dark of [true,false]){
    const h=harness({dark});await h.flush();const line="x = ACAOGRUPO('fdValidacao';'';'')";
    await h.write(line,line.indexOf("''")+1);
    a.equal(h.ghost().style.background,dark?"#282a36":"#fff");a.equal(h.ghost().style.pointerEvents,"none");
    a.equal(h.ghost().style.border,"0");a.equal(h.el.value,line);
  }
});
