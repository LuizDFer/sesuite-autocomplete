# SESuite Autocomplete

Extensão independente para o editor original de fórmulas clássico do SoftExpert Suite. Não substitui o editor, não altera a ribbon e não salva fórmulas. O preenchimento contextual é exibido em ghost text inline, sem painel de sugestões.

## Instalação

1. Extraia o ZIP.
2. Abra `edge://extensions` ou `chrome://extensions`.
3. Ative o modo de desenvolvedor e carregue sem compactação a pasta `extension`.
4. Abra a janela clássica de uma regra. Clique no ícone da extensão **uma única vez por domínio** e conceda acesso. Nas próximas janelas do mesmo domínio, o autocomplete e a captura de contexto iniciam automaticamente. A permissão e o registro são reaproveitados ao reiniciar o navegador e ao atualizar a extensão. Se revogar o acesso, trocar de domínio, perfil ou reinstalar a extensão, poderá ser necessário conceder acesso novamente. O ícone permanece disponível para atualizar manualmente, respeitando o intervalo de captura.

## Uso

Digite normalmente no editor original. Quando houver uma sugestão:

- ↑ / ↓: alternar opções inline.
- →: aceitar a opção atual.
- Esc: dispensar a sugestão.
- Enter e Tab: comportamento original, sem preencher automaticamente. Tab permanece livre para o Smart Tools.

Exemplo: após selecionar `fdValidacao` em `ACAOGRUPO`, as opções incluem exibir editável, somente leitura, requerido, não requerido e ocultar. A descrição é exibida junto à sugestão, sem integrar o código. A seta direita insere apenas a fórmula.

Em `ACAO`, selecione uma coluna ou referência confirmada no primeiro argumento ainda provisório (separe vários alvos com vírgula). As setas permitem selecionar uma intenção que distribui os alvos nos nove argumentos conforme a assinatura da função. Para preencher campos, cada valor tem seu próprio argumento; o autocomplete sugere variáveis locais compatíveis. A reescrita integral só é oferecida quando os outros argumentos ainda estão vazios, nunca sobre uma ação já configurada.

## Contexto e requisições

- Usa dados de metadados já carregados no navegador quando há correspondência exata da revisão.
- Quando não disponíveis, a captura ao abrir uma regra reaproveita a sessão autenticada e o mecanismo de exportação SEFORM utilizado no Smart Tools: até uma descoberta GET e um POST de exportação, sem repetição em caso de erro.
- Cache por origem/revisão na sessão do navegador: 20 minutos. Capturas concorrentes da mesma revisão compartilham o resultado. Há orçamento de uma captura de rede por origem a cada minuto (inclusive capturas manuais); as demais consultam somente os metadados locais. A expiração não dispara requisições por timer.
- Nada é requisitado ao servidor por tecla ou movimento do cursor; nenhuma integração externa, token, telemetria ou API de IA.
- O catálogo BPM só é sugerido quando já carregado e relacionado à revisão do formulário. Nenhuma requisição adicional para BPM.
- O cache do Smart Tools é independente. Instalar ambos é possível, mas os caches e limites de captura são independentes.
- A ausência de metadados não impede sugestões de funções estáticas; identificadores desconhecidos não são inventados.

## Arquivos

- `manifest.json`: permissões e registro.
- `background.js`: captura, autenticação existente e cache.
- `catalog.js`: normalização dos metadados.
- `language.js`: assinaturas, contextos, variáveis e combinações de ações.
- `autocomplete.js`: camada visual e integração com o textarea nativo.

## Validação

Execute `node --test tests/*.cjs` com Node.js 20 ou superior. Os testes usam somente dados fictícios e simulações do navegador; não validam a renderização real nem substituem a homologação no SESuite da empresa. A versão inicial reconhece `formula`, `txformula` e `preEditor_tx` no editor clássico identificado pela rota `generic/gn_editor` com `classname=formeditor`. Não há garantia de compatibilidade com todas as versões ou funções da plataforma.

As combinações de ações se baseiam nas assinaturas disponíveis na documentação pública do projeto SESuite MCP e nas convenções utilizadas nas regras do Smart Tools. As listas e elementos gráficos são tratados separadamente, sem assumir que aceitam as mesmas ações dos campos. Sempre confira o resultado com a verificação nativa de erros antes de salvar.
