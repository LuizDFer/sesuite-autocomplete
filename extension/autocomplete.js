(function(root){
  "use strict";
  if(root.SEAutocomplete)return;
  const L=root.SELanguage, ID=/^[A-Za-z0-9_-]{1,128}$/;
  let state=null,serial=0,scheduled=0,current=null,choice=0,dismissed="",symbols=null,editing=false;
  let mirror=null,ghost=null,ghostCode=null,ghostLabel=null,observed=null;
  const props=["fontFamily","fontSize","fontWeight","fontStyle","fontStretch","fontVariant","letterSpacing","wordSpacing","lineHeight","textTransform","textIndent","textAlign","direction","tabSize","paddingTop","paddingRight","paddingBottom","paddingLeft","wordBreak","overflowWrap"];

  // Contexto e catálogo de sessão
  function context(){
    let frame=window;
    for(let depth=0;depth<15;depth++){
      try{
        const url=new URL(frame.location.href),params=Object.fromEntries([...url.searchParams].map(([k,v])=>[k.toLowerCase(),v]));
        if(/\/generic\/gn_editor(?:\/|$)/i.test(url.pathname)&&params.classname?.toLowerCase()==="formeditor"){
          const revision=params.oidrevisionform||frame.document.querySelector('input[name="oidrevisionform"]')?.value||"";
          return {revision:ID.test(revision)?revision:"",origin:url.origin,direct:depth===0};
        }
        if(frame===frame.parent)break;frame=frame.parent;
      }catch{break;}
    }
    return null;
  }
  function eligible(el){
    return el instanceof HTMLTextAreaElement&&!el.disabled&&!el.readOnly&&el.getClientRects().length&&
      getComputedStyle(el).visibility==="visible"&&!el.closest(".monaco-editor,.CodeMirror,.cm-editor,.ace_editor");
  }
  function target(el){
    if(!eligible(el))return false;
    const all=[...document.querySelectorAll("textarea")].filter(eligible);
    const named=all.filter(x=>/^(formula|txformula|preEditor_tx)$/i.test(x.id)||/^(formula|txformula|preEditor_tx)$/i.test(x.name));
    return named.length===1&&named[0]===el;
  }
  const same=(a,b)=>!!a&&!!b&&a.revision===b.revision&&a.origin===b.origin;
  async function refresh(force=false){
    const ctx=context();
    if(!ctx){state=null;serial++;hide();return;}
    if(same(state,ctx)&&!force)return;
    const version=++serial;state={...ctx,catalog:null,expiresAt:0};
    if(!ctx.revision){schedule();return;}
    try{
      const r=await chrome.runtime.sendMessage({type:"se-auto-metadata",revision:ctx.revision});
      if(version!==serial||!same(ctx,context()))return;
      if(r?.ok&&r.catalog?.revision===ctx.revision){state.catalog=r.catalog;state.expiresAt=r.expiresAt;}
    }catch{}
    schedule();
  }
  function catalog(){
    return same(state,context())&&state?.expiresAt>Date.now()?state.catalog:null;
  }

  // Ghost inline: apenas desenho, nunca um segundo editor.
  function ensure(){
    if(ghost?.isConnected)return;
    mirror=document.createElement("div");ghost=document.createElement("div");
    ghostCode=document.createElement("span");ghostLabel=document.createElement("span");
    ghost.dataset.seautoGhost="";ghost.setAttribute("aria-hidden","true");
    mirror.setAttribute("aria-hidden","true");ghost.append(ghostCode,ghostLabel);
    Object.assign(mirror.style,{position:"fixed",left:"0",top:"-10000px",visibility:"hidden",pointerEvents:"none",border:"0",margin:"0",height:"auto",minHeight:"0",maxHeight:"none",boxSizing:"border-box",display:"block",overflow:"visible"});
    Object.assign(ghost.style,{position:"fixed",display:"none",zIndex:"2147483646",pointerEvents:"none",userSelect:"none",margin:"0",padding:"0",border:"0",borderRadius:"0",boxShadow:"none",whiteSpace:"pre",overflow:"hidden",textOverflow:"clip",boxSizing:"border-box"});
    document.documentElement.append(mirror,ghost);
  }
  function hide(){if(ghost)ghost.style.display="none";current=null;}
  function backdrop(el){
    for(let e=el;e;e=e.parentElement){
      const c=getComputedStyle(e).backgroundColor;
      if(c&&c!=="transparent"&&c!=="rgba(0, 0, 0, 0)")return c;
    }
    return getComputedStyle(document.documentElement).colorScheme.includes("dark")?"#202124":"#fff";
  }
  function measure(el,pos,end){
    ensure();
    const cs=getComputedStyle(el),rect=el.getBoundingClientRect();
    for(const p of props)mirror.style[p]=cs[p];
    mirror.style.whiteSpace=el.wrap==="off"||cs.whiteSpace==="pre"?"pre":"pre-wrap";
    mirror.style.overflowWrap=el.wrap==="off"?"normal":cs.overflowWrap==="normal"?"break-word":cs.overflowWrap;
    mirror.style.width=el.clientWidth+"px";
    const before=document.createTextNode(el.value.slice(0,pos)),mark=document.createElement("span"),last=document.createElement("span");
    mark.textContent="\u200b";last.textContent="\u200b";
    mirror.replaceChildren(before,mark,document.createTextNode(el.value.slice(pos,end)),last);
    const base=mirror.getBoundingClientRect(),m=mark.getBoundingClientRect(),e=last.getBoundingClientRect();
    const left=rect.left+el.clientLeft,top=rect.top+el.clientTop;
    return {cs,rect,clip:{left,top,right:left+el.clientWidth,bottom:top+el.clientHeight},
      caret:{x:left+m.left-base.left-el.scrollLeft,y:top+m.top-base.top-el.scrollTop,h:m.height},
      end:{x:left+e.left-base.left-el.scrollLeft,y:top+e.top-base.top-el.scrollTop,h:e.height}};
  }
  function draw(item){
    const {el,pos,end,line,proposal,value,cat}=item,tail=el.value.slice(pos,end);
    const {cs,clip,caret,end:lineEnd}=measure(el,pos,end);
    const text=L.ghost(proposal,value,cat),label=L.description(proposal,value,cat);
    if(!text&&!label){hide();return false;}
    // Project empty delimiter scaffolds only; do not paint over real code.
    const scaffold=proposal.kind!=="intent"&&tail&&/^[\s'";,()]*$/.test(tail)&&Math.abs(caret.y-lineEnd.y)<2;
    const at=tail&&!scaffold?lineEnd:caret;
    if(at.x<clip.left||at.x>clip.right-16||at.y<clip.top-2||at.y+at.h>clip.bottom+2){hide();return false;}
    for(const p of ["fontFamily","fontSize","fontWeight","fontStyle","fontStretch","fontVariant","letterSpacing","wordSpacing","lineHeight","tabSize"])ghost.style[p]=cs[p];
    ghost.style.color=cs.color;ghost.style.left=at.x+"px";ghost.style.top=at.y+"px";
    ghost.style.lineHeight=Math.max(at.h,1)+"px";ghost.style.height=Math.max(at.h,1)+"px";ghost.style.maxWidth=Math.max(0,clip.right-at.x-2)+"px";
    ghost.style.background=scaffold?backdrop(el):"transparent";
    ghostCode.replaceChildren();
    const hint=document.createElement("span");hint.style.opacity=".43";hint.textContent=text;ghostCode.append(hint);
    if(scaffold&&proposal.kind!=="intent"){const rest=document.createElement("span");rest.textContent=tail;ghostCode.append(rest);}
    ghostLabel.style.opacity=".57";ghostLabel.textContent=label?" — "+label:"";
    ghost.style.minWidth=scaffold?Math.min(clip.right-at.x-2,Math.max(0,lineEnd.x-at.x))+"px":"0";
    ghost.style.display="block";
    return true;
  }
  function schedule(){
    if(scheduled)return;
    scheduled=requestAnimationFrame(()=>{scheduled=0;update();});
  }
  function update(){
    const el=document.activeElement,ctx=context();
    if(!ctx||!target(el)||el.selectionStart!==el.selectionEnd||el.value.length>200000||editing){hide();return;}
    if(!same(state,ctx))refresh();
    const pos=el.selectionStart,start=el.value.lastIndexOf("\n",pos-1)+1,n=el.value.indexOf("\n",pos),end=n<0?el.value.length:n;
    const line=el.value.slice(start,end);
    if(line.length>15000){hide();return;}
    if(!symbols||symbols.doc!==el.value||symbols.start!==start){
      const preceding=el.value.slice(0,start);
      symbols={doc:el.value,start,vars:L.indexSymbols(preceding),literal:L.openLiteral(preceding)};
    }
    if(symbols.literal){hide();return;}
    const cat=catalog(),proposal=L.suggest(line,cat,symbols.vars,pos-start);
    if(!proposal.values.length){hide();return;}
    const sig=el.value+"\u0000"+pos;
    if(sig===dismissed){hide();return;}
    const key=sig+"\u0000"+proposal.kind+"\u0000"+proposal.values.join("\u0001");
    if(current?.key!==key)choice=0;
    choice=Math.min(choice,proposal.values.length-1);
    const item={el,pos,start,end,line,cat,proposal,key,sig,value:proposal.values[choice],doc:el.value};
    current=item;
    if(!draw(item))current=null;
  }
  function valid(){
    return current&&ghost?.style.display==="block"&&document.activeElement===current.el&&
      current.el.value===current.doc&&current.el.selectionStart===current.pos&&current.el.selectionEnd===current.pos&&target(current.el)&&context();
  }
  function accept(item){
    const plan=L.accept(item.line,item.proposal,item.value,item.cat);
    if(!plan)return false;
    const el=item.el,from=item.start+plan.from,to=item.start+plan.to,cursor=item.start+plan.cursor;
    const expected=el.value.slice(0,from)+plan.insert+el.value.slice(to);
    if(el.maxLength>=0&&expected.length>el.maxLength)return false;
    editing=true;hide();
    try{
      // Native insertion retains undo when supported; setRangeText is the fallback.
      const original=el.value;
      el.setSelectionRange(from,to);
      try{document.execCommand("insertText",false,plan.insert);}catch{}
      if(el.value===original&&el.value!==expected){
        el.setRangeText(plan.insert,from,to,"end");
        el.dispatchEvent(new Event("input",{bubbles:true}));
      }
      if(el.value!==expected)return false;
      el.setSelectionRange(cursor,cursor);
      return true;
    }finally{editing=false;choice=0;dismissed="";schedule();}
  }

  // Eventos locais; Tab continua livre para a Smart Tools.
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    if(e.key==="Escape"&&valid()){dismissed=current.sig;hide();return;}
    if(!valid()){schedule();return;}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      e.preventDefault();e.stopImmediatePropagation();
      const count=current.proposal.values.length;
      choice=(choice+(e.key==="ArrowDown"?1:-1)+count)%count;
      current.value=current.proposal.values[choice];draw(current);return;
    }
    if(e.key==="ArrowRight"){
      const item=current;
      const plan=L.accept(item.line,item.proposal,item.value,item.cat);
      if(plan&&target(item.el)){
        e.preventDefault();e.stopImmediatePropagation();accept(item);
      }
      return;
    }
    // Enter is always native and removes the old suggestion immediately.
    if(e.key==="Enter"||e.key==="Tab"||e.key==="ArrowLeft")hide();
    schedule();
  },true);
  for(const event of ["input","keyup","selectionchange","click","scroll","compositionend"])
    document.addEventListener(event,schedule,true);
  document.addEventListener("compositionstart",()=>{editing=true;hide();},true);
  document.addEventListener("compositionend",()=>{editing=false;schedule();},true);
  document.addEventListener("focusin",()=>{
    refresh();schedule();
    if(typeof ResizeObserver==="function"&&target(document.activeElement)){
      observed?.disconnect();observed=new ResizeObserver(schedule);observed.observe(document.activeElement);
    }
  },true);
  document.addEventListener("focusout",()=>{hide();observed?.disconnect();},true);
  window.addEventListener("resize",schedule);
  window.addEventListener("pageshow",()=>refresh());
  window.addEventListener("popstate",()=>refresh());
  window.addEventListener("pagehide",()=>hide());
  chrome.runtime.onMessage.addListener(msg=>{
    if(msg?.type==="se-auto-refresh"&&context()?.revision===msg.revision)refresh(true);
  });
  root.SEAutocomplete={context,refresh};
  refresh();schedule();
})(globalThis);
