# OPNServer — Progresso de Desenvolvimento (V1)

Este documento acompanha o estado atual e as próximas etapas do projeto **OPNServer**, alinhado ao [README.md](README.md), às skills em [.agent/skills/](.agent/skills/) e à documentação em [docs/](docs/).

---

## Resumo do Estágio Atual

- **Último marco concluído:** **DNS Manager (Samba Internal DNS)** (100% do [checklist](docs/checklist/dns.md) concluído com daemon privilegiado, API FastAPI, proteção ao AD, build em `app/` e documentação em [Implementação DNS.md](docs/dev-implementações/DNS/Implementação%20DNS.md)), após a conclusão anterior de **Active Directory — Users and Computers** ([checklist](docs/checklist/Active%20Directory%20-%20Users%20and%20Computers.md)) com suas **duas customizações essenciais** documentadas em `docs/Customizações/`:
  1. **Desabilitar e Reabilitar Computador no Samba 4 AD DC** ([Desabilitar computador.md](docs/Customizações/Desabilitar%20Computador/Desabilitar%20computador.md)): backup prévio da chave de confiança (`unicodePwd`, `supplementalCredentials`, `pwdLastSet` e SPNs) no SQLite, rotação temporária + bloqueio `UAC 4098` ao desativar e restauração byte-a-byte via OID bypass (`1.3.6.1.4.1.7165.4.3.12:0`) ao reativar — bloqueando logons de domínio imediatamente sem exigir reingresso da estação Windows.
  2. **Controle de Horário de Logon (`logonHours`)** ([Horario de logon.md](docs/Customizações/Horario%20de%20logon/Horario%20de%20logon.md)): gravação dos 21 bytes UTC padrão ADUC no `sam.ldb` combinada com reconciliador em background a cada 60s (`_lifespan` em `backend/app/main.py`) + reconciliação imediata ao salvar, utilizando `ad_logon_hours_auto_disabled` no SQLite para diferenciar bloqueio automático por horário (`(Fora de horário)`) de bloqueio administrativo manual.
- **Autenticação do Painel Revisada:** acesso à interface administrativa do OPNServer restrito a usuários locais pertencentes ao grupo `opnadmin` via PAM + `opnserver-authd`.
- **Próximo módulo na fila:** **DHCP Server (Kea DHCP)** (preencher [docs/checklist/dhcp.md](docs/checklist/dhcp.md)) ou **File Server (Samba SMB/CIFS)** / **Group Policy (GPO)**.

---

## Etapa 1 — Desenvolvimento Frontend (React + TypeScript + Microsoft Fluent UI v9)

> **Status:** Em andamento (shell desktop, Active Directory Users & Computers, Server Manager, Rede, Explorer, Notepad, Calculadora e telas iniciais ativos; faltam integrações finais de DNS, GPO, Services, DHCP, File Server, Segurança e RBAC).

### Já desenvolvido
- [x] Estrutura base do projeto em `frontend/` (`React 18`, `TypeScript`, `Vite`, `@fluentui/react-components` v9, `@fluentui/react-icons`, `react-router-dom`) e build de produção em `app/` *(nota: recompilar `app/` antes da próxima publicação em produção)*
- [x] Ativos visuais da V1 organizados em `frontend/public/images/` (`background.jpg`, `background-lock.jpg`, `logon.jpg`, ícones SVG em `Icons/` e `frontend/public/icons/`)
- [x] Roteamento inicial protegido por estado de sessão (`frontend/src/routes/AppRoutes.tsx`)
- [x] Tela de Login estilo Windows Server (`frontend/src/pages/LoginPage.tsx`) com autenticação local restrita ao grupo `opnadmin`, prompt inicial para maximizar tela e alternância de tela cheia
- [x] Experiência de tela cheia com barra superior branca estilo RDP do Windows 11 (`FullscreenRdpBar.tsx`) e ícone sutil de tela cheia na bandeja inferior direita (`DesktopLayout.tsx` e `LoginPage.tsx`)
- [x] Shell Desktop administrativo com barra de tarefas, ícones arrastáveis, seleção em grade, menu de contexto, menu iniciar e alerta periódico para troca de senha inicial (`DesktopLayout.tsx`, `StartMenu.tsx`, `ModuleWindow.tsx`, `ModuleIcon.tsx`)
- [x] Persistência de preferências (wallpaper, layout, posições) no SQLite e merge automático de novos ícones da área de trabalho (`useDesktopState.ts`)
- [x] Registro central de módulos (`frontend/src/modules/registry.ts`) e indicador visual de status (`ServiceStatusBadge.tsx`)
- [x] **Módulo Active Directory — Users and Computers (`ActiveDirectoryView.tsx` + `adService.ts`) concluído (100% do checklist):**
  - [x] Árvore real do domínio (`Users`, `Computers`, `Domain Controllers`, `Builtin`, OUs) e filtro para ocultar contas/grupos do sistema
  - [x] CRUD de Unidades Organizacionais (criar, renomear/editar, proteção contra exclusão acidental e exclusão recursiva segura)
  - [x] CRUD completo de Usuários (assistente de criação, cópia de usuário modelo, abas **Geral**, **Conta**, **Perfil** e **Membro de**, redefinição de senha, ativar/desativar, vencimento da conta, mover via menu ou *Drag and Drop* e grade 7×24 de **Horário de logon** com status `(Fora de horário)`)
  - [x] CRUD completo de Grupos (Tipo `Security`/`Distribution`, Escopo `Global`/`Domain local`/`Universal`, gerenciamento de membros e exclusão protegida)
  - [x] Gerenciamento de Computadores (propriedades, grupos, mover via *Drag and Drop*, redefinir conta, excluir com bloqueio para DCs e **Desativar/Ativar Conta** com customização de preservação de chave de confiança)
- [x] **Módulo DNS Manager (`DnsManagerView.tsx` + `dnsService.ts`) concluído (100% do checklist):**
  - [x] Árvore estilo Windows Server (`DNS` → `<HOSTNAME>` → `Zonas de Pesquisa Direta` / `Zonas de Pesquisa Inversa`) e colunas redimensionáveis por arraste (`Nome`, `Tipo`, `Dados`, `TTL`, `Carimbo de data/hora`)
  - [x] Janelas `DraggableMmcWindow` consistentes com o AD (sem escurecer fundo, fechamento ao clicar fora) para *Novo host*, registros (`A`, `CNAME`, `PTR`, `MX`, `TXT`), zonas, encaminhadores e teste de resolução
- [x] Views implementadas/integradas para:
  - [x] Gerenciador do Servidor / Dashboard e Assistente de Funções / Promoção AD (`ServerManagerView.tsx`, `AddRolesWizardWindow.tsx`, `AdPromotionWizardWindow.tsx`)
  - [x] Rede IPv4 (`NetworkView.tsx`)
  - [x] Sistema (`SystemView.tsx` + `SystemPropertiesWindow.tsx`)
  - [x] Linux Explorer (`ExplorerView.tsx`) com abertura de arquivos de texto no Bloco de Notas
  - [x] Bloco de Notas (`NotepadView.tsx` + `notepadService.ts`) e Calculadora (`CalculatorView.tsx`)
  - [x] Gerenciador de Tarefas / Monitoramento (`TaskManagerView.tsx`)
- [x] Views iniciais (aguardando integração completa com backend/daemon):
  - [x] Política de Grupo / GPO (`GroupPolicyView.tsx`)
  - [x] Serviços systemd (`ServicesView.tsx` + `systemdService.ts`)
  - [x] Terminal (`TerminalView.tsx` + `terminalService.ts`)

### Pendente para concluir o Frontend
- [ ] Implementar módulo **DHCP Server (Kea DHCP)** (`modules/dhcp/` + `services/dhcpService.ts`: escopos, reservas MAC, concessões e ativação manual controlada)
- [ ] Implementar módulo **File Server (Samba SMB/CIFS)** (`modules/file-server/` + `services/fileServerService.ts`: compartilhamentos, permissões integradas ao AD e confirmação de remoção)
- [ ] Implementar módulo **Segurança e Auditoria** (`modules/security/` + `services/securityService.ts`: consulta de `audit_logs` e políticas)
- [ ] Integrar **Política de Grupo (GPO)** e **Serviços (`systemd`)** ao backend real, padronizando os 5 estados oficiais de serviços e corrigindo rota duplicada `/api` em `systemdService.ts`
- [ ] Aplicar **RBAC** na interface conforme grupos autorizados e remover fallbacks legados de desenvolvimento
- [ ] Revisar/restringir `TerminalView.tsx` conforme diretrizes de segurança da V1
- [ ] Aprimorar fluxo visual de confirmação e feedback de **rollback automático de rede** em `NetworkView.tsx` e confirmações explícitas em operações destrutivas pendentes

---

## Etapa 2 — Banco de Dados (SQLite + SQLAlchemy + Migrations)

> **Status:** Concluído (Schema inicial V1 em produção e utilizado pelos módulos ativos).

- [x] Migração inicial versionada `database/migrations/001_initial_schema.sql` com todas as tabelas base da V1:
  - `schema_migrations`
  - `app_settings` (fuso inicial `America/Sao_Paulo`, `ui.default_wallpaper`, proteção de OUs, backup de trust de computadores desabilitados `ad_disabled_computer_trust_backup` e lista `ad_logon_hours_auto_disabled`)
  - `user_preferences` (preferências da interface e layout do desktop)
  - `provisioning_state` (estado do Samba AD e troca da senha inicial)
  - `network_snapshots` (snapshots para rollback automático de rede)
  - `audit_logs` (trilha de auditoria imutável com índices em `created_at`, `module`, `username`)
- [x] Engine SQLite e sessão por requisição em `backend/app/core/` (`config.py`, `database.py`) com `PRAGMA foreign_keys = ON`, `busy_timeout = 5000` e modo `WAL`
- [x] Modelos ORM em `backend/app/models/settings.py` e schemas em `backend/app/schemas/preferences.py`
- [x] Fronteira arquitetural preservada: nenhuma tabela local de usuários, senhas ou grupos substituindo o sistema/Samba AD

---

## Etapa 3 — Backend Core e Daemon Privilegiado (`opnserver-authd`)

> **Status:** Em andamento (Daemon privilegiado `opnserver-authd` operacional via socket Unix; Auth, AD, Rede, Roles, Sistema, Telemetria, Preferências e Explorer ativos; pendentes `systemd`, escrita completa no Explorer e novos módulos).

### Já desenvolvido
- [x] Estrutura em `backend/app/` (`api/`, `core/`, `models/`, `schemas/`, `services/auth_service.py`, `main.py`) e `backend/requirements.txt`
- [x] Daemon privilegiado `system/permissions/opnserver-authd.py` + unit `system/systemd/opnserver-authd.service` + perfil PAM `system/pam/opnserver` executando operações privilegiadas com isolamento do processo FastAPI
- [x] Healthcheck conectado ao SQLite (`GET /api/health` em `backend/app/api/health.py`)
- [x] Coleta real de telemetria Linux (`backend/app/core/linux_telemetry.py`) atendendo `GET /api/system/info` e `GET /api/monitoring/overview`
- [x] Preferências da interface persistidas no SQLite com auditoria (`GET/PUT /api/system/preferences` em `preferences.py`)
- [x] Gerenciamento de Rede IPv4 (`backend/app/api/network.py`) com leitura real via `ip -j addr` e aplicação via Netplan/`opnserver-authd`
- [x] Leitura real de diretórios e arquivos de texto no Linux (`backend/app/api/explorer.py` com bloqueio de diretórios críticos do SO) e endpoints de escrita preparados
- [x] Provisionamento de Funções e Promoção de Controlador de Domínio (`backend/app/api/roles.py`)

### Pendente
- [ ] Implementar integração controlada com **systemd** (`/api/services`: `start`, `stop`, `restart`, `enable`, `disable`, falhas e logs apenas para lista de serviços autorizados)
- [ ] Concluir escrita controlada de **Sistema** (hostname, data/hora, fuso `America/Sao_Paulo`, NTP) e **Linux Explorer / Bloco de Notas** (`PUT /api/explorer/file`, `POST /api/explorer/paste`, criação, renomeação e exclusão com auditoria)
- [ ] Estruturar camada dedicada `backend/app/integrations/` e `backend/app/security/` conforme crescimento dos módulos

---

## Etapa 4 — Autenticação, Active Directory (Samba 4 AD DC) e RBAC

> **Status:** Active Directory (Users & Computers) **Concluído**; Autenticação do painel revisada para `opnadmin`; RBAC fino entre módulos pendente.

- [x] Sessão via cookie `HttpOnly` assinado com HMAC-SHA256 (`backend/app/core/security.py`)
- [x] Autenticação local via PAM controlada pelo `opnserver-authd` permitindo acesso ao painel apenas para membros do grupo `opnadmin` e bloqueando `root` (`backend/app/api/auth.py`, `backend/app/services/auth_service.py`)
- [x] **Módulo Active Directory (`/api/ad/*` em `backend/app/api/ad.py` + ações `*_ad_*` em `opnserver-authd.py`) concluído:**
  - [x] Visão geral do domínio e listagem real de objetos no `sam.ldb`
  - [x] Gestão completa de OUs (criar, editar, proteger contra exclusão acidental e excluir)
  - [x] Gestão completa de Usuários (criar, copiar, editar Geral/Conta/Perfil/Membro de, redefinir senha, ativar/desativar, expiração, mover e excluir com proteção a contas críticas)
  - [x] Gestão completa de Grupos (criar com tipo/escopo, editar propriedades e membros, excluir com proteção)
  - [x] Gestão completa de Computadores (editar propriedades/grupos, mover, redefinir conta, excluir com bloqueio a DCs)
  - [x] **Customização 1:** Desativar/Ativar Computadores com backup/restauração segura de `unicodePwd`, `supplementalCredentials`, `pwdLastSet` e SPNs
  - [x] **Customização 2:** Controle de Horário de Logon (`logonHours`) com reconciliador automático em background (60s) + sincronização imediata e separação entre bloqueio por horário e bloqueio manual
  - [x] Trilha completa de auditoria em `audit_logs`
- [ ] Expandir **RBAC** granular por papéis/grupos para delegação de módulos específicos (DNS, DHCP, File Server, Rede, Segurança)

---

## Etapa 5 — Serviços de Rede (Samba Internal DNS & Kea DHCP)

> **Status:** **Samba Internal DNS Concluído**; Kea DHCP pendente.

- [x] **Samba Internal DNS** (`/api/dns` em `backend/app/api/dns.py` + ações `*_dns_*` em `opnserver-authd.py`): todas as entregas de [docs/checklist/dns.md](docs/checklist/dns.md) concluídas (estado funcional + resolução UDP local, diagnóstico `lookup`, zonas diretas/reversas, CRUD de `A`, `CNAME`, `PTR`, `MX`, `TXT`, proteção de `SOA`/`NS`/`SRV`/registros AD, encaminhadores com `testparm -s` + rollback e auditoria).
- [ ] **Kea DHCP** (`/api/dhcp`): preencher [docs/checklist/dhcp.md](docs/checklist/dhcp.md) e implementar serviço **desabilitado por padrão**, escopos, reservas MAC, concessões e ativação manual controlada

---

## Etapa 6 — File Server (Samba SMB/CIFS) e GPOs

> **Status:** Parcialmente iniciado (consulta inicial de status `smbd` em `GET /api/explorer/fileserver`).

- [ ] **File Server (Samba SMB/CIFS)** (`/api/file-server`): listar, criar, editar e remover compartilhamentos com confirmação explícita e integração de permissões aos usuários/grupos do Samba AD
- [ ] **Group Policy (GPO)** (`/api/gpo`): leitura, vinculação a OUs e administração básica de políticas do domínio no Samba 4 AD DC

---

## Etapa 7 — Nginx, Instalador, Atualização, Rollback, Testes e Documentação

> **Status:** Em andamento (Scripts de produção e documentação de arquitetura/customizações ativos; pendentes testes automatizados e ajustes finais de empacotamento).

### Já desenvolvido
- [x] Scripts oficiais de produção em `scripts/` (`install.sh`, `update.sh`, `rollback.sh`): Nginx HTTPS porta `8001`, proxy `/api/` → `127.0.0.1:8000`, SQLite (`dbopnserver`), `opnserver-backend.service`, `opnserver-authd.service`, backup pré-update e rollback interativo
- [x] Documentação organizada em `docs/`:
  - `docs/OPNArchitec/`, `docs/OPNModules/`, `docs/OPNScripts/`, `docs/OPNSec/`, `docs/OPNTools/`
  - `docs/checklist/` (`Active Directory - Users and Computers.md` concluído, `dns.md` pronto, `dhcp.md` e `explorer.md` criados)
  - `docs/dev-implementações/` (documentação completa do provisionamento Samba AD e do módulo *Users and Computers*)
  - `docs/Customizações/` (documentação ilustrada e técnica de *Desabilitar Computador* e *Horário de Logon*)

### Pendente
- [ ] Recompilar o bundle de produção do frontend em `app/` após as últimas entregas do módulo AD e autenticação
- [ ] Estruturar suíte de testes automatizados em `tests/` (unitários, API REST FastAPI, interface e validação funcional em Ubuntu Server 26.04)
- [ ] Consolidar empacotamento final de `system/` (`systemd/`, `nginx/`, `pam/`, `permissions/`) e provisionamento integrado dos novos serviços (Kea DHCP, SMB/CIFS) no `scripts/install.sh`
