(function (root) {
  "use strict";
  const definitions = {
    ACAOGRUPO:["Formulário",["grupo","ops","texto"]],
    ACAOITEMGRAFICO:["Formulário",["grafico","grafops","texto"]],
    ACAO:["Formulário",["habilitar","desabilitar","requerido","opcional","exibir","ocultar","limpar","recarregar","preencher"]],
    VALORCAMPO:["Formulário",["tabela","coluna"]],
    VALORLISTA:["Formulário",["tabela","referencia","refcol"]],
    EXECUTESCRIPT:["Formulário",["botao","evento"]],
    ATIVIDADE:["Processo",["atividade"]],
    INICIADOR:["Processo",["usuario"]], SOLICITANTE:["Processo",["usuario"]],
    USUARIOLOGADO:["Usuário",["usuariologado"]],
    IDENTIFICADORSESUITE:["Processo",[]], TITULOPROCESSO:["Processo",[]],
    HOJE:["Data e hora",[]], HORASERVIDOR:["Data e hora",[]],
    DIA:["Data e hora",["expr"]], MES:["Data e hora",["expr"]], ANO:["Data e hora",["expr"]],
    ANTES:["Data e hora",["expr","expr"]], DEPOIS:["Data e hora",["expr","expr"]],
    DATAIGUAL:["Data e hora",["expr","expr"]], DIASENTRE:["Data e hora",["expr","expr"]],
    TEXTOPARANUMERO:["Conversão",["expr"]],
    ALERT:["Mensagem",["texto"]], CONFIRM:["Mensagem",["texto"]],
    QUERYEXECUTE:["Consulta",["texto","texto"]],
    HABILITARACAOGRID:["Formulário",["grid","gridops"]], DESABILITARACAOGRID:["Formulário",["grid","gridops"]]
  };
  const words=["SE","SENAO","FIM","RETORNO","VERDADEIRO","FALSO","E","OU","NULO"];
  const fields=["habilitar","desabilitar","requerido","opcional","exibir","ocultar","limpar","recarregar","preencher"];
  const fieldLabels=["Habilitar","Desabilitar","Requerido","Não requerido","Exibir","Ocultar","Limpar","Recarregar","Preencher"];
  const ops=["Exibir","Ocultar","Habilitar","Desabilitar","Requerido","Não requerido","Recarregar","Limpar"];
  const grafops=["Exibir","Ocultar","Habilitar","Desabilitar"];
  const gridops=["Incluir","Alterar","Excluir"];
  const actionPresets=[
    {label:"Exibir para edição",ops:"Exibir,Habilitar,Recarregar",graphic:"Exibir,Habilitar",slots:[0,4,7]},
    {label:"Exibir somente leitura",ops:"Desabilitar,Não requerido,Exibir,Recarregar",graphic:"Exibir,Desabilitar",slots:[1,3,4,7]},
    {label:"Exibir editável e obrigatório",ops:"Exibir,Habilitar,Requerido,Recarregar",slots:[0,2,4,7]},
    {label:"Exibir editável e não requerido",ops:"Exibir,Habilitar,Não requerido,Recarregar",slots:[0,3,4,7]},
    {label:"Ocultar",ops:"Desabilitar,Não requerido,Ocultar,Recarregar",graphic:"Ocultar,Desabilitar",slots:[1,3,5,7]},
    {label:"Exibir e preencher",slots:[0,4,8],fill:true},
    {label:"Somente preencher",slots:[8],fill:true},
    {label:"Somente desabilitar",ops:"Desabilitar",graphic:"Desabilitar",slots:[1]},
    {label:"Somente habilitar",ops:"Habilitar",graphic:"Habilitar",slots:[0]},
    {label:"Somente requerer",ops:"Requerido",slots:[2]},
    {label:"Somente não requerer",ops:"Não requerido",slots:[3]},
    {label:"Somente exibir",ops:"Exibir",graphic:"Exibir",slots:[4]},
    {label:"Somente ocultar",ops:"Ocultar",graphic:"Ocultar",slots:[5]},
    {label:"Limpar",ops:"Limpar",slots:[6]},
    {label:"Recarregar",ops:"Recarregar",slots:[7]}
  ];
  const presets={
    ops:actionPresets.map(a=>a.ops).filter(Boolean),
    grafops:actionPresets.map(a=>a.graphic).filter(Boolean),
    gridops:["Incluir,Alterar,Excluir"]
  };
  const opposed=[["Exibir","Ocultar"],["Habilitar","Desabilitar"],["Requerido","Não requerido"]];
  const plain=v=>typeof v==="string"&&v&&!/['";()\r\n]/.test(v);
  const equal=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
  const none=()=>({prefix:"",values:[]});

  function openLiteral(text){
    let quote="",comment=false;
    for(let i=0;i<text.length;i++){
      const c=text[i],n=text[i+1];
      if(comment){if(c==="\n")comment=false;continue;}
      if(quote){
        if(c==="\\"&&(n===quote||n==="\\")){i++;continue;}
        if(c===quote){if(n===quote)i++;else quote="";}
        continue;
      }
      if(c==="/"&&n==="/"){comment=true;i++;continue;}
      if(c==="'"||c==='"')quote=c;
    }
    return !!quote;
  }
  function indexSymbols(text){
    let vars=new Map(),stack=[],quote="";
    for(const raw of text.split("\n")){
      const wasQuoted=!!quote;
      let end=raw.length;
      for(let i=0;i<raw.length;i++){
        const c=raw[i],next=raw[i+1];
        if(quote){if(c==="\\"&&(next===quote||next==="\\")){i++;continue;}if(c===quote){if(next===quote)i++;else quote="";}continue;}
        if(c==="/"&&next==="/"){end=i;break;}
        if(c==="'"||c==='"')quote=c;
      }
      if(wasQuoted||quote)continue;
      const line=raw.slice(0,end).trim();
      if(/^SE\s*\(/i.test(line)){stack.push({base:new Map(vars),first:null});continue;}
      if(/^SENAO$/i.test(line)&&stack.length){const b=stack.at(-1);b.first=new Map(vars);vars=new Map(b.base);continue;}
      if(/^FIM$/i.test(line)&&stack.length){
        const b=stack.pop(),other=b.first||b.base,merged=new Map();
        for(const [k,v] of other){const u=vars.get(k);if(u)merged.set(k,{name:u.name,mode:u.mode===v.mode?u.mode:"",type:u.type===v.type?u.type:""});}
        vars=merged;continue;
      }
      const m=/^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(line);
      if(!m||words.includes(m[1].toUpperCase())||Object.hasOwn(definitions,m[1].toUpperCase()))continue;
      const key=m[1].toLowerCase(),rhs=m[2].trim();
      const activity=/^ATIVIDADE\s*\(\s*(['"])(Identificador|Nome)\1\s*\)$/i.exec(rhs);
      let mode=activity?activity[2].toLowerCase():"",type=activity?"texto":"";
      if(/^HOJE\s*\(\s*\)$/i.test(rhs))type="data";
      else if(/^(?:HORASERVIDOR|USUARIOLOGADO|INICIADOR|SOLICITANTE|IDENTIFICADORSESUITE|TITULOPROCESSO)\s*\(/i.test(rhs)||/^['"]/.test(rhs))type="texto";
      else if(/^(?:DIA|MES|ANO|DIASENTRE|TEXTOPARANUMERO)\s*\(/i.test(rhs)||/^[+-]?\d+(?:[.,]\d+)?$/.test(rhs))type="numero";
      else if(/^(?:ANTES|DEPOIS|DATAIGUAL)\s*\(/i.test(rhs)||/^(?:VERDADEIRO|FALSO)$/i.test(rhs))type="booleano";
      else if(/^[A-Za-z_]\w*$/.test(rhs)){const source=vars.get(rhs.toLowerCase());mode=source?.mode||"";type=source?.type||"";}
      if(vars.size<500||vars.has(key))vars.set(key,{name:m[1],mode,type});
    }
    return [...vars.values()].reverse();
  }
  const names=vars=>vars.map(v=>typeof v==="string"?v:v.name);
  function activitySuggestion(line,cat,vars,pos,lex){
    if(!cat?.activities?.length)return null;
    const before=line.slice(0,pos),after=line.slice(pos),m=/(?:^\s*SE\s*\(|[ (]\s*(?:E|OU)\s+|\(\s*)([A-Za-z_]\w*)\s*(?:<>|!=|=)\s*(['"])([^'"\r\n]*)$/i.exec(before);
    if(!m)return null;
    const active=lex.calls.filter(c=>c.open<pos&&pos<=(c.close??lex.comment));
    if(!active.some(c=>c.name==="SE")||active.some(c=>c.name&&c.name!=="SE"))return null;
    const opening=pos-m[3].length-1;
    if(scan(before).quoteStart!==opening)return null;
    const symbol=vars.find(v=>typeof v!=="string"&&equal(v.name,m[1]));
    if(!symbol?.mode)return null;
    const closed=after.startsWith(m[2]);
    if(!closed&&after&&!/^\s*(?:\)|$)/.test(after))return null;
    const prefix=m[3],key=symbol.mode==="identificador"?"id":"name";
    const values=filter(cat.activities.map(a=>a[key]),prefix,true).filter(v=>!closed||!equal(v,prefix));
    return {kind:"activity",prefix,values,from:pos-prefix.length,to:pos,closing:closed?"":m[2]};
  }

  // Estrutura e navegação
  function template(name,cat){
    const def=definitions[name.toUpperCase()];
    if(!def)return null;
    name=name.toUpperCase();
    const slots=def[1].map(type=>type==="expr"?"":type==="tabela"&&plain(cat?.table)?"'"+cat.table+"'":"''");
    const text=name+"("+slots.join(";")+")";
    let index=0;
    if(def[1][0]==="tabela"&&slots[0]!=="''"&&slots.length>1)index=1;
    const cursor=slots.length?name.length+1+slots.slice(0,index).reduce((n,s)=>n+s.length+1,0)+(slots[index].startsWith("'")?1:0):text.length;
    return {text,cursor};
  }

  function scan(line){
    const calls=[],stack=[];
    let quote="",quoteStart=-1,comment=line.length;
    for(let i=0;i<line.length;i++){
      const c=line[i],n=line[i+1];
      if(quote){
        if(c==="\\"&&(n===quote||n==="\\")){i++;continue;}
        if(c===quote){
          if(n===quote){i++;continue;}
          quote="";quoteStart=-1;
        }
        continue;
      }
      if(c==="'"||c==='"'){quote=c;quoteStart=i;continue;}
      if(c==="/"&&n==="/"){comment=i;break;}
      if(c==="("){
        const m=/([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(line.slice(0,i));
        const call={name:m?.[1]?.toUpperCase()||"",start:m?.index??i,open:i,close:null,slots:[],next:i+1};
        stack.push(call);calls.push(call);
      }else if(c===";"&&stack.length){
        const call=stack.at(-1);call.slots.push({start:call.next,end:i});call.next=i+1;
      }else if(c===")"&&stack.length){
        const call=stack.pop();call.slots.push({start:call.next,end:i});call.close=i;
      }
    }
    for(const call of stack)call.slots.push({start:call.next,end:comment});
    return {calls,comment,quoteStart};
  }
  function context(line,pos=line.length,lex=scan(line)){
    if(pos>lex.comment)return null;
    const candidates=lex.calls.filter(c=>c.open<pos&&pos<=(c.close??lex.comment)).sort((a,b)=>b.open-a.open);
    const call=candidates[0];
    if(!call||!definitions[call.name])return null;
    const index=call.slots.findIndex(s=>pos>=s.start&&pos<=s.end);
    if(index<0)return null;
    const types=definitions[call.name][1];
    const type=types[index]||(call.name==="ACAO"&&index>=fields.length?"expr":null);
    return type?{call,index,type,slot:call.slots[index]}:null;
  }
  function bounds(line,slot){
    const raw=line.slice(slot.start,slot.end);
    const leading=raw.match(/^\s*/)[0].length;
    const trailing=raw.trimEnd().length;
    const start=slot.start+leading,end=slot.start+Math.max(leading,trailing);
    if(line[start]==="'"||line[start]==='"'){
      const closed=end>start+1&&line[end-1]===line[start];
      return {start:start+1,end:closed?end-1:end,quoted:true,closed};
    }
    return {start,end,quoted:false,closed:false};
  }
  function slotValue(line,slot){
    if(!slot)return "";
    const b=bounds(line,slot);return line.slice(b.start,b.end);
  }
  function move(line,pos,dir){
    const ctx=context(line,pos);
    if(!ctx||ctx.call.close===null)return null;
    const {call,index}=ctx;
    const target=index+dir;
    if(target<0)return {cursor:call.start};
    if(target<call.slots.length){
      const b=bounds(line,call.slots[target]);
      return {cursor:b.end};
    }
    // ACAO recebe uma variável por coluna de preenchimento. Não inventa os valores.
    if(call.name==="ACAO"&&call.slots.length>=fields.length){
      const selected=slotValue(line,call.slots[8]).split(",").filter(plain);
      const missing=selected.length-(call.slots.length-fields.length);
      if(missing>0){
        return {from:call.close,to:call.close,insert:";".repeat(missing),cursor:call.close+1};
      }
    }
    return {cursor:call.close+1};
  }

  // Sugestões contextuais
  function available(type,cat,vars,ctx,line){
    const values=(cat?.fields||[]);
    const col=values.filter(x=>x.type!=="1"&&!x.refOid).map(x=>x.column);
    if(fields.includes(type))return values.filter(x=>x.type==="1"
      ?["habilitar","exibir","ocultar","requerido","opcional","limpar","desabilitar"].includes(type)&&x.reference
      :x.column&&!x.refOid).map(x=>x.type==="1"?x.reference:x.column);
    if(type==="coluna"||type==="referencia"||type==="refcol"){
      const selected=slotValue(line,ctx.call.slots[0]);
      if(selected&&cat?.table&&!equal(selected,cat.table))return [];
    }
    return ({
      grupo:cat?.groups?.map(x=>x.id),
      grafico:cat?.graphics?.map(x=>x.id),
      coluna:col,
      referencia:values.map(x=>x.reference),
      refcol:values.filter(x=>equal(x.reference,slotValue(line,ctx.call.slots[1]))).map(x=>x.refCol||x.refcol),
      tabela:[cat?.table], botao:cat?.buttons?.map(x=>x.id), evento:["Clique"],
      grid:cat?.graphics?.filter(x=>String(x.type)==="16").map(x=>x.id),
      atividade:["Identificador","Nome"], usuario:["Nome","Login","Matrícula"],
      ops,grafops,gridops,usuariologado:["Nome","Login","Matrícula","Código"],expr:exprNames(vars,cat,ctx,line)
    })[type]||[];
  }
  function exprNames(vars,cat,ctx,line){
    if(ctx.call.name!=="ACAO"||ctx.index<fields.length)return names(vars);
    const column=slotValue(line,ctx.call.slots[8]).split(",")[ctx.index-fields.length]?.trim();
    const f=cat?.fields?.find(x=>equal(x.column,column));
    const type=f?.type==="14"?"data":["3","17"].includes(f?.type)?"texto":"";
    return names([...vars].sort((a,b)=>Number(b.type===type&&!!type)-Number(a.type===type&&!!type)));
  }
  function compatible(existing,candidate){
    const added=candidate.split(",");
    const all=[...existing,...added];
    return new Set(all.map(v=>v.toLowerCase())).size===all.length&&
      !opposed.some(pair=>pair.every(v=>all.some(x=>equal(x,v))));
  }
  function filter(values,prefix,allowExact=false){
    return [...new Set(values.filter(v=>plain(v)&&v.toLowerCase().startsWith(prefix.toLowerCase())&&(allowExact||!equal(v,prefix))))].slice(0,100);
  }
  const targetKey=f=>f.type==="1"?f.reference:f.column;
  const safeId=v=>typeof v==="string"&&/^[A-Za-z0-9_.-]{1,128}$/.test(v);
  function fieldIntent(line,ctx,pos,cat){
    const {call,index,slot}=ctx;
    if(call.name!=="ACAO"||index!==0||!bounds(line,slot).quoted||pos!==bounds(line,slot).end)return null;
    if(call.slots.slice(1).some(s=>line.slice(s.start,s.end).trim()!== "''"&&line.slice(s.start,s.end).trim()!=='""'&&line.slice(s.start,s.end).trim()!==""))return null;
    if(call.slots.length>9)return null;
    const raw=slotValue(line,slot),targets=raw.split(",").map(v=>v.trim());
    if(!targets.length||targets.some(v=>!safeId(v))||new Set(targets.map(v=>v.toLowerCase())).size!==targets.length)return null;
    const fs=targets.map(v=>(cat?.fields||[]).find(f=>equal(targetKey(f),v)));
    if(fs.some(f=>!f))return null;
    const hasList=fs.some(f=>f.type==="1"),canFill=fs.every(f=>["3","14","15","17"].includes(f.type)&&!f.refOid);
    const choices=actionPresets.filter(a=>(!a.fill||canFill)&&(!hasList||a.label!=="Recarregar"))
      .map(a=>hasList?{...a,slots:a.slots.filter(slot=>slot!==7)}:a);
    if(!choices.length)return null;
    return {kind:"intent",prefix:"",values:choices.map(a=>a.label),choices,targets:fs.map(targetKey),from:call.start,to:call.close===null?call.slots.at(-1).end:call.close+1};
  }
  function aliasMatch(v,prefix,cat,type){
    if(!["grupo","grafico","botao","grid","coluna","referencia",...fields].includes(type))return false;
    const all=[...(cat?.groups||[]),...(cat?.graphics||[]),...(cat?.fields||[]),...(cat?.buttons||[])];
    const norm=x=>String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
    return all.some(x=>[x.id,x.column,x.reference].some(k=>equal(k,v))&&[x.id,x.label,x.column,x.reference].some(k=>norm(k).startsWith(norm(prefix))));
  }
  function suggest(line,cat,variables=[],pos=line.length){
    const lex=scan(line);
    if(pos>lex.comment)return none();
    const activity=activitySuggestion(line,cat,variables,pos,lex);
    if(activity)return activity;
    const ctx=context(line,pos,lex);
    if(ctx){
      const {call,slot,type,index}=ctx,b=bounds(line,slot);
      const intent=fieldIntent(line,ctx,pos,cat);
      if(intent)return intent;
      if(pos!==b.end||pos<b.start)return none();
      // Em valores de texto e posições ainda incompletas, a escrita manual permanece livre.
      if(type!=="expr"&&!b.quoted)return none();
      if(type==="expr"&&b.quoted)return none();
      let raw=line.slice(b.start,pos);
      const multi=Object.hasOwn(presets,type)||fields.includes(type);
      const parts=multi?raw.split(","):[raw];
      const prefix=parts.pop()||"";
      const previous=parts.map(x=>x.trim()).filter(Boolean);
      let values=available(type,cat,variables,ctx,line);
      if(multi){
        const base=values.filter(plain);
        values=[...(previous.length?[]:presets[type]||[]),...base];
        values=values.filter(v=>compatible(previous,v));
        // Se a ação/coluna já existe por inteiro, oferecer o próximo valor com vírgula.
        const actual=base.find(v=>equal(v,prefix));
        if(actual&&compatible(previous,actual)){
          for(const next of base)if(compatible([...previous,actual],next))values.push(actual+","+next);
        }
      }
      const hint=call.name==="ACAO"?fieldLabels[index]||"Valor de preenchimento":"";
      const matches=filter(values,prefix);
      for(const value of values)if(plain(value)&&!equal(value,prefix)&&!matches.includes(value)&&aliasMatch(value,prefix,cat,type))matches.push(value);
      return {prefix,values:matches.slice(0,100),kind:"argument",from:pos-prefix.length,to:pos,multi,ctx,hint};
    }
    // Não completar dentro de comentários, texto literal ou chamada desconhecida.
    if(lex.calls.some(c=>c.name&&c.name!=="SE"&&c.open<pos&&pos<=(c.close??lex.comment)))return none();
    const before=line.slice(0,pos),after=line.slice(pos);
    const beforeLex=scan(before);
    if(beforeLex.comment<before.length||beforeLex.quoteStart>=0||/^[A-Za-z0-9_]/.test(after))return none();
    const m=/[A-Za-z_][A-Za-z0-9_]*$/.exec(before);
    if(!m)return none();
    const prefix=m[0],hasCall=/^\s*\(/.test(after);
    const values=filter([...names(variables),...Object.keys(definitions),...words],prefix,true)
      .filter(v=>!equal(v,prefix)||(definitions[v]&&!hasCall))
      .sort((a,b)=>Number(equal(b,prefix))-Number(equal(a,prefix)));
    return {prefix,values,kind:"name",from:pos-prefix.length,to:pos,hasCall};
  }
  function ghost(proposal,value,cat){
    if(proposal.kind==="intent")return "";
    if(proposal.kind==="name"&&definitions[value]&&!proposal.hasCall){
      return template(value,cat).text.slice(proposal.prefix.length);
    }
    return (value.toLowerCase().startsWith(proposal.prefix.toLowerCase())?value.slice(proposal.prefix.length):value)+(proposal.closing||"");
  }
  function description(proposal,value,cat){
    if(proposal.kind==="intent")return value;
    if(proposal.kind==="argument"){
      const type=proposal.ctx.type;
      const a=actionPresets.find(a=>(type==="ops"?a.ops:type==="grafops"?a.graphic:null)===value);
      if(a)return a.label;
      if(type==="ops"||type==="grafops"||type==="gridops")return "";
      if(type==="expr")return proposal.hint||"Variável";
      const found=[...(cat?.fields||[]),...(cat?.groups||[]),...(cat?.graphics||[]),...(cat?.buttons||[])].find(f=>[f.id,f.column,f.reference].some(k=>equal(k,value)));
      return found?.label&&!equal(found.label,value)?found.label:proposal.hint||"";
    }
    return "";
  }
  function accept(line,proposal,value,cat){
    if(!proposal?.values?.includes(value))return null;
    const {from,to}=proposal;
    if(proposal.kind==="intent"){
      const choice=proposal.choices.find(a=>a.label===value),args=Array(9).fill("''");
      if(!choice)return null;
      for(const index of choice.slots)args[index]="'"+proposal.targets.join(",")+"'";
      if(choice.fill)args.push(...proposal.targets.map(()=>""));
      const insert="ACAO("+args.join(";")+")";
      return {from,to,insert,cursor:choice.fill?from+5+args.slice(0,9).reduce((n,x)=>n+x.length+1,0):from+insert.length};
    }
    if(proposal.kind==="activity"){const insert=value+proposal.closing;return {from,to,insert,cursor:from+insert.length+(proposal.closing?0:1)};}
    if(proposal.kind==="name"&&definitions[value]&&!proposal.hasCall){
      const t=template(value,cat);return {from,to,insert:t.text,cursor:from+t.cursor};
    }
    let cursor=from+value.length;
    if(proposal.kind==="argument"&&!proposal.multi&&proposal.ctx.call.close!==null){
      const next=line.slice(0,from)+value+line.slice(to);
      const plan=move(next,cursor,1);
      if(plan&&!plan.insert)cursor=plan.cursor;
    }
    return {from,to,insert:value,cursor};
  }
  root.SELanguage={definitions,words,openLiteral,indexSymbols,suggest,template,context,move,ghost,accept,description,actionPresets};
  if(typeof module!=="undefined")module.exports=root.SELanguage;
})(globalThis);
