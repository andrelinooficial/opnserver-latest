# Padrão Visual de Janelas e Diálogos do OPNServer

Todas as novas janelas pequenas, subjanelas de propriedades, permissões, configurações avançadas, seletores de objetos e diálogos administrativos do OPNServer **devem** seguir este Design System, extraído da janela **Permissões para `<objeto>`** ([EntryPropertiesWindow.tsx](../../frontend/src/components/EntryPropertiesWindow.tsx)).

---

## 1. Princípios Obrigatórios
1. **Sem escurecimento do fundo:** janelas e subjanelas flutuantes não devem escurecer o restante da área de trabalho (`overlay` sem fundo escuro).
2. **Sempre arrastáveis:** toda janela/subjanela deve permitir arraste pela barra de título (`data-mmc-titlebar="true"`, `cursor: move`).
3. **Rolagem interna controlada:** listas e tabelas devem rolar **dentro** de suas próprias caixas com borda, mantendo títulos, botões de ação e o rodapé (`OK`, `Cancelar`, `Aplicar`) sempre visíveis sem esticar a janela.
4. **Identidade consistente:** não misturar `<Dialog>` padrão do Fluent UI com caixas customizadas diferentes para o mesmo tipo de fluxo administrativo; seguir os tokens abaixo.

---

## 2. Tokens de Design (Cores, Bordas e Tipografia)

### Contêiner da Janela
- `backgroundColor`: `#f0f0f0`
- `border`: `1px solid #8f8f8f`
- `borderRadius`: `0` *(cantos retos padrão Windows Server)*
- `boxShadow`: `0 10px 28px rgba(0, 0, 0, 0.25)`
- `fontFamily`: `'Segoe UI', system-ui, -apple-system, sans-serif`
- `fontSize`: `12px`
- `color`: `#111827`
- **Largura padrão (janelas pequenas):** `min(386px, calc(100vw - 24px))` (usar `450px–620px` apenas quando houver tabelas multi-coluna como *Configurações de Segurança Avançadas*).

### Barra de Título (`titleBar`)
- `height`: `30px`
- `backgroundColor`: `#f5f5f5`
- `padding`: `0 4px 0 10px`
- Conteúdo: ícone `16px` à esquerda + título `12px` (`fontWeight: 400`, `color: #374151`, `textOverflow: ellipsis`) + botão fechar `X` (`Dismiss16Regular`, `appearance="subtle"`, `size="small"`).

### Barra de Abas (`tabsBar`) e Corpo (`tabBody`)
- **`tabsBar`:** `backgroundColor: #f0f0f0`, `padding: 6px 10px 0`, `gap: 2px`.
- **Aba inativa (`tabBtn`):** `height: 22px`, `padding: 0 10px`, `backgroundColor: #f5f5f5`, `color: #374151`, `border: 1px solid #d9d9d9`, `borderBottom: none`, `borderTopLeftRadius: 2px`, `borderTopRightRadius: 2px`.
- **Aba ativa (`tabBtnActive`):** `height: 24px`, `backgroundColor: #ffffff`, `color: #111827`, `top: 1px`, `borderBottom: 1px solid #ffffff`.
- **Corpo (`tabBody`):** `margin: 0 10px`, `padding: 12px`, `backgroundColor: #ffffff`, `border: 1px solid #d9d9d9`, `display: flex`, `flexDirection: column`, `gap: 8px`.
  - Em janelas de Propriedades / Permissões: `height: 385px` (mantendo a mesma altura entre a janela pai e a subjanela de edição).

### Listas, Caixas de Permissão e Campos
- **Caixas de lista / permissões (`securityList` / tabela interna):**
  - `border: 1px solid #828790`
  - `borderRadius: 0`
  - `backgroundColor: #ffffff`
  - `overflowY: auto`
- **Linhas selecionáveis (`securityRow`):**
  - `padding: 3px 8px`, `fontSize: 12px`, `gap: 6px`
  - Hover: `#e5f3ff`
  - Selecionada (`securityRowActive`): `#cce8ff`
- **Inputs e Textareas (`subInput`):**
  - `border: 1px solid #7a7a7a`
  - `backgroundColor: #ffffff` (`#e5e7eb` quando `disabled`)
  - `fontSize: 12px`, `color: #111827`
  - Usar `spellCheck={false}` em campos de identificadores, domínios e contas AD.
- **GroupBox (`groupBox`):**
  - `border: 1px solid #d0d0d0`, `padding: 12px`, legenda posicionada na borda superior (`top: -9px`, `left: 8px`).

### Botões (`winBtn`) e Rodapé (`footer`)
- **`winBtn`:**
  - `minWidth: 74px`, `height: 24px`, `padding: 0 12px`, `fontSize: 12px`
  - `border: 1px solid #adadad`, `borderRadius: 2px`
  - `backgroundColor: #e1e1e1`, `color: #111827`
  - Hover: `backgroundColor: #e5f1fb`, borda `#0078d7`
  - Desabilitado: `color: #6b7280`, `cursor: default`
- **`footer`:**
  - `display: flex`, `justifyContent: flex-end`, `gap: 8px`, `padding: 10px`, `backgroundColor: #f0f0f0`
  - Ordem padrão dos botões: `OK`, `Cancelar`, `Aplicar`.

---

## 3. Ícones e Mensagens
- **Usuários e Grupos (AD / Segurança / Compartilhamento):** utilizar sempre os ícones coloridos padrão do módulo Active Directory (`MmcUserIcon` em azul `#60A5FA/#1D4ED8` e `MmcGroupIcon` em verde/azul `#4ADE80/#15803D`), evitando ícones monocromáticos de linha.
- **Alertas inline na janela:** `backgroundColor: #fee2e2`, `color: #b91c1c`, `padding: 6px 8px`, `fontSize: 11.5px`.
- **Internacionalização:** todos os textos visíveis devem usar `t('English', 'Português')` via `useI18n()`.
