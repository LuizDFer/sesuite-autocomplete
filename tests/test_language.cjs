const {test}=require("node:test"),a=require("node:assert/strict"),L=require("../extension/language.js");
const cat={table:"solicitacao",groups:[{id:"fdValidacao",label:"Validação"}],graphics:[{id:"fdValidacao",type:"7",label:"Validação"},{id:"lblAviso",type:"10"}],buttons:[{id:"btnSalvar"}],fields:[
  {column:"executor",id:"iptExecutor",label:"Responsável pela análise",type:"3"},
  {column:"dataValidacao",id:"iptData",label:"Data de validação",type:"14"},
  {reference:"refStatus",refCol:"nome",id:"lstStatus",label:"Status",type:"1",refOid:"r1"}
],activities:[{id:"VALIDAR",name:"Validar"}]};
const at=(line,token)=>line.indexOf(token)+token.length;
const apply=(line,p,v)=>{const t=L.accept(line,p,v,cat);return {text:line.slice(0,t.from)+t.insert+line.slice(t.to),cursor:t.cursor};};
test("function signatures, delimiters and argument cursor",()=>{
  const p=L.suggest("x = ACAOG",cat);
  const t=apply("x = ACAOG",p,"ACAOGRUPO");
  a.equal(t.text,"x = ACAOGRUPO('';'';'')");a.equal(t.cursor,t.text.indexOf("''")+1);
});
test("fieldset label and identifier complete to confirmed ID",()=>{
  const line="x = ACAOGRUPO('Val';'';'')",p=L.suggest(line,cat,[],at(line,"Val"));
  a.ok(p.values.includes("fdValidacao"));const t=apply(line,p,"fdValidacao");
  a.equal(t.text,"x = ACAOGRUPO('fdValidacao';'';'')");a.equal(t.cursor,t.text.indexOf("''")+1);
});
test("semantic presets are ordered and independently fill only group ops",()=>{
  const line="x = ACAOGRUPO('fdValidacao';'';'')",pos=line.indexOf("''")+1,p=L.suggest(line,cat,[],pos);
  a.equal(p.values[0],"Exibir,Habilitar,Recarregar");
  for(const [op,label] of [["Desabilitar,Não requerido,Exibir,Recarregar","Exibir somente leitura"],["Exibir,Habilitar,Requerido,Recarregar","Exibir editável e obrigatório"],["Exibir,Habilitar,Não requerido,Recarregar","Exibir editável e não requerido"],["Desabilitar,Não requerido,Ocultar,Recarregar","Ocultar"]]){
    a.ok(p.values.includes(op));a.equal(L.description(p,op,cat),label);
    a.equal(apply(line,p,op).text,"x = ACAOGRUPO('fdValidacao';'"+op+"';'')");
  }
  const graphic="x = ACAOITEMGRAFICO('fdValidacao';'';'')";
  a.ok(L.suggest(graphic,cat,[],graphic.indexOf("''")+1).values.every(s=>!/Requerido|Recarregar|Limpar/.test(s)));
});
test("manual ops remain compatible with existing comma-separated operations",()=>{
  const line="x = ACAOGRUPO('fdValidacao';'Exibir,Habilitar,';'')";
  const p=L.suggest(line,cat,[],at(line,"Exibir,Habilitar,"));
  a.ok(p.values.includes("Requerido"));a.ok(!p.values.includes("Desabilitar"));a.ok(!p.values.includes("Ocultar"));
});
test("ACAO field choice leads to intents and nine positional arguments",()=>{
  const line="x = ACAO('exec';'';'';'';'';'';'';'';'')",p=L.suggest(line,cat,[],at(line,"exec"));
  const picked=apply(line,p,"executor");
  const q=L.suggest(picked.text,cat,[],picked.cursor);a.equal(q.kind,"intent");
  const configs=[
    ["Exibir para edição","ACAO('executor';'';'';'';'executor';'';'';'executor';'')"],
    ["Exibir somente leitura","ACAO('';'executor';'';'executor';'executor';'';'';'executor';'')"],
    ["Exibir editável e obrigatório","ACAO('executor';'';'executor';'';'executor';'';'';'executor';'')"],
    ["Exibir editável e não requerido","ACAO('executor';'';'';'executor';'executor';'';'';'executor';'')"],
    ["Ocultar","ACAO('';'executor';'';'executor';'';'executor';'';'executor';'')"]
  ];
  for(const [option,expected] of configs)a.equal(apply(picked.text,q,option).text,"x = "+expected);
});
test("two selected fields: correct value slots and ranked variables",()=>{
  const line="x = ACAO('executor,dataValidacao';'';'';'';'';'';'';'';'')",p=L.suggest(line,cat,[],at(line,"executor,dataValidacao"));
  const t=apply(line,p,"Exibir e preencher");
  a.equal(t.text,"x = ACAO('executor,dataValidacao';'';'';'';'executor,dataValidacao';'';'';'';'executor,dataValidacao';;)");
  const vars=L.indexSymbols("loggedUser = USUARIOLOGADO('Nome')\ndata = HOJE()\n");
  let q=L.suggest(t.text,cat,vars,t.cursor);a.equal(q.values[0],"loggedUser");
  const one=apply(t.text,q,"loggedUser");q=L.suggest(one.text,cat,vars,one.cursor);a.equal(q.values[0],"data");
  const done=apply(one.text,q,"data");
  a.match(done.text,/'executor,dataValidacao';loggedUser;data\)$/);
});
test("never rewrite an existing nonempty action; lists cannot fill",()=>{
  const line="x = ACAO('executor';'dataValidacao';'';'';'';'';'';'';'')";
  a.notEqual(L.suggest(line,cat,[],at(line,"executor")).kind,"intent");
  const li="x = ACAO('refStatus';'';'';'';'';'';'';'';'')";
  const p=L.suggest(li,cat,[],at(li,"refStatus"));
  a.ok(p.values.includes("Exibir editável e obrigatório"));
  a.equal(apply(li,p,"Exibir editável e obrigatório").text,"x = ACAO('refStatus';'';'refStatus';'';'refStatus';'';'';'';'')"); // no Recarregar for lists
  a.ok(p.values.every(v=>!v.toLowerCase().includes("preencher")));
  a.ok(p.values.includes("Somente exibir"));
});
test("VALORCAMPO, VALORLISTA and confirmed process IDs",()=>{
  const t=apply("v = VALORC",L.suggest("v = VALORC",cat),"VALORCAMPO");
  a.equal(t.text,"v = VALORCAMPO('solicitacao';'')");
  a.ok(L.suggest(t.text,cat,[],t.cursor).values.includes("executor"));
  const list="v = VALORLISTA('solicitacao';'refStatus';'')",p=L.suggest(list,cat,[],list.indexOf("''")+1);
  a.deepEqual(p.values,["nome"]);
  const line="SE(ativ = 'VAL",vars=L.indexSymbols("ativ = ATIVIDADE('Identificador')\n");
  a.deepEqual(L.suggest(line,cat,vars).values,["VALIDAR"]);
});
test("no completion in comments or quoted literals, no invented fields or unrelated table",()=>{
  for(const x of ["// ACAOG","x = 'ACAO","x = VALORCAMPO('outra';'ex","UNKNOWN(ACAOG"])a.equal(L.suggest(x,cat).values.length,0);
  a.equal(L.suggest("x = ACAOGRUPO('fd",null).values.length,0);
  a.equal(L.openLiteral("x = 'texto\n"),true);
  a.equal(L.openLiteral("// 'texto\n"),false);
});
test("conditional variables, aliases and unknown type remain conservative",()=>{
  const vars=L.indexSymbols("ativ = ATIVIDADE('Identificador')\nSE(VERDADEIRO)\nx = HOJE()\nFIM\netapa = ativ\n");
  a.ok(vars.some(v=>v.name==="etapa"&&v.mode==="identificador"));a.ok(!vars.some(v=>v.name==="x"));
});
