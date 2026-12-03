# OPNServer — Progresso de Desenvolvimento (V1)

Este documento acompanha o estado atual e as próximas etapas do projeto **OPNServer**, alinhado ao [README.md](README.md), às skills em [.agent/skills/](.agent/skills/) e à documentação em [docs/](docs/).

---

## Etapa 1 — Desenvolvimento Frontend (React + TypeScript + Microsoft Fluent UI v9)

> **Status:** Em andamento (interface principal, desktop, tela cheia, Notepad e build `app/` ativos; faltam módulos DHCP, File Server, Segurança e RBAC).

### Já desenvolvido
- [x] Estrutura base do projeto em `frontend/` (`React 18`, `TypeScript`, `Vite`, `@fluentui/react-components` v9, `@fluentui/react-icons`, `react-router-dom`) e build de produção publicado em `app/`
- [x] Ativos visuais da V1 organizados em `frontend/public/images/` (`background.jpg`, `background-lock.jpg`, `logon.jpg`, ícones SVG dos módulos e `icon-notepad-opnserver.svg`)
- [x] Roteamento inicial protegido por estado de sessão (`frontend/src/routes/AppRoutes.tsx`)
- [x] Tela de Login estilo Windows Server (`frontend/src/pages/LoginPage.tsx`) com prompt inicial para maximizar tela e alternância de tela cheia
- [x] Experiência de tela cheia com barra superior branca estilo RDP do Windows 11 (`FullscreenRdpBar.tsx`) e ícone sutil de tela cheia na bandeja inferior direita (`DesktopLayout.tsx` e `LoginPage.tsx`)
- [x] Shell Desktop administrativo com barra de tarefas, ícones arrastáveis, seleção em grade, menu de contexto, menu iniciar e alerta periódico a cada 5 minutos para troca da senha inicial (`DesktopLayout.tsx`, `StartMenu.tsx`, `ModuleWindow.tsx`, `ModuleIcon.tsx`)
- [x] Persistência de preferências (wallpaper, layout, posições) no SQLite e merge automático de novos ícones da área de trabalho (`useDesktopState.ts`)
- [x] Registro central de módulos (`frontend/src/modules/registry.ts`) e indicador visual de status (`ServiceStatusBadge.tsx`)
- [x] Views iniciais dos módulos:
  - [x] Gerenciador do Servidor / Dashboard (`ServerManagerView.tsx`)
  - [x] Active Directory (`ActiveDirectoryView.tsx`)
  - [x] DNS (`DnsManagerView.tsx`)
  - [x] Linux Explorer (`ExplorerView.tsx`) com abertura de arquivos de texto por duplo clique no Bloco de Notas
  - [x] Bloco de Notas / Notepad (`NotepadView.tsx` + `notepadService.ts`) sem guias, menus básicos e leitura real via API
  - [x] Rede IPv4 (`NetworkView.tsx`)
  - [x] Serviços systemd (`ServicesView.tsx`)
  - [x] Sistema (`SystemView.tsx`)
  - [x] Gerenciador de Tarefas / Monitoramento (`TaskManagerView.tsx`)
- [x] Cliente HTTP base (`frontend/src/services/apiClient.ts`) e integração real com `/api/auth`, `/api/system`, `/api/monitoring`, `/api/network/interfaces`, `/api/explorer` e `/api/system/preferences`

### Pendente para concluir o Frontend
- [ ] Implementar módulo **DHCP Server (Kea DHCP)** (`modules/dhcp/` + `services/dhcpService.ts`: escopos, DNS primário pré-preenchido com IP do servidor, reservas MAC, concessões, validações e ativação manual controlada)
- [ ] Implementar módulo **File Server (Samba SMB/CIFS)** (`modules/file-server/` + `services/fileServerService.ts` + registro em `registry.ts`: compartilhamentos, permissões integradas ao AD e confirmação de remoção)
- [ ] Implementar módulo **Segurança e Auditoria** (`modules/security/` + `services/securityService.ts`: consulta de logs de auditoria e políticas)
- [ ] Remover fallback local de login em dev de `useAuth.tsx` quando a autenticação Samba AD estiver ativa em produção
- [ ] Aplicar **RBAC** na interface (filtrar/desabilitar módulos e ações conforme grupos do Samba AD)
- [ ] Padronizar os **5 estados oficiais de serviços** (`Ativo`, `Inativo`, `Parado`, `Falha`, `Não configurado`) em `systemdService.ts` e `ServiceStatusBadge.tsx`
- [ ] Corrigir rota duplicada `/api` em `systemdService.ts` (`/api/services` → `/services`, pois `apiClient.ts` já prefixa `/api`)
- [ ] Revisar/remover `TerminalView.tsx` e `terminalService.ts` (diretriz de segurança da V1 proíbe terminal genérico ou execução de comandos arbitrários pelo frontend)
- [ ] Implementar fluxo visual de confirmação e feedback de **rollback automático de rede** em `NetworkView.tsx`
- [ ] Exigir diálogos de confirmação explícita em todas as operações destrutivas (exclusões no Explorer, DNS, File Server, parada/reinício de serviços críticos)

---

## Etapa 2 — Banco de Dados (SQLite + SQLAlchemy + Migrations)

> **Status:** Concluído (Schema inicial V1 em produção).

- [x] Migração inicial versionada `database/migrations/001_initial_schema.sql` com todas as tabelas base da V1:
  - `schema_migrations`
  - `app_settings` (fuso inicial `America/Sao_Paulo`, `ui.default_wallpaper`)
  - `user_preferences` (preferências da interface e layout do desktop)
  - `provisioning_state` (estado do Samba AD e troca da senha inicial)
  - `network_snapshots` (snapshots para rollback automático de rede)
  - `audit_logs` (trilha de auditoria imutável com índices em `created_at`, `module`, `username`)
- [x] Engine SQLite e sessão por requisição em `backend/app/core/` (`config.py`, `database.py`) com `PRAGMA foreign_keys = ON`, `busy_timeout = 5000` e modo `WAL`
- [x] Modelos ORM em `backend/app/models/settings.py` e schemas em `backend/app/schemas/preferences.py`
- [x] Fronteira arquitetural preservada: nenhuma tabela local de usuários, senhas ou grupos substituindo o Samba AD

---

## Etapa 3 — Backend Core e Integração FastAPI com o Linux

> **Status:** Em andamento (Telemetria real, Preferências, Explorer leitura e Auth bootstrap operacionais; faltam escritas privilegiadas, `systemd` e Netplan rollback).

### Já desenvolvido
- [x] Estrutura inicial em `backend/app/` (`api/`, `core/`, `models/`, `schemas/`, `main.py`) e `backend/requirements.txt`
- [x] Healthcheck conectado ao SQLite (`GET /api/health` em `backend/app/api/health.py`)
- [x] Coleta real de telemetria Linux em `backend/app/core/linux_telemetry.py` atendendo `GET /api/system/info` e `GET /api/monitoring/overview` (hostname, FQDN, Ubuntu version, uptime, CPU, memória, discos, interfaces de rede, status de serviços e top processos)
- [x] Preferências da interface persistidas no SQLite com auditoria (`GET/PUT /api/system/preferences` em `preferences.py`)
- [x] Leitura real de interfaces IPv4 (`GET /api/network/interfaces` em `network.py`) via `ip -j addr`, gateway e `/etc/resolv.conf`
- [x] Leitura real de diretórios e arquivos de texto no Linux (`GET /api/explorer/disks`, `GET /api/explorer/list`, `GET /api/explorer/user-folder`, `GET /api/explorer/fileserver`, `GET /api/explorer/file` com bloqueio de `/etc`, `/root`, `/proc`, `/sys`, `/dev`, `/boot`, `/run`)
- [x] Endpoints preparados (`501 Not Implemented`) para futura escrita: `PUT /api/network/interfaces/{name}/ipv4`, `POST /api/explorer/paste` e `PUT /api/explorer/file`

### Pendente
- [ ] Estruturar camadas `backend/app/services/`, `backend/app/integrations/` e `backend/app/security/`
- [ ] Definir mecanismos de execução privilegiada controlada e auditável em `system/permissions/` (sem `root` irrestrito no processo FastAPI)
- [ ] Exigir sessão autenticada (`get_current_session`) em todas as rotas administrativas (incluindo `preferences.py`, `system.py`, `monitoring.py`, `network.py` e `explorer.py`)
- [ ] Implementar escrita de **Sistema** (hostname, data/hora, fuso `America/Sao_Paulo`, sincronização NTP nativa)
- [ ] Implementar integração controlada com **systemd** (`/api/services`: `start`, `stop`, `restart`, `enable`, `disable`, falhas e logs apenas para lista de serviços autorizados)
- [ ] Implementar escrita de **Rede IPv4** via Netplan com `network_snapshots` e **rollback automático** por timeout
- [ ] Implementar escrita controlada no **Linux Explorer / Bloco de Notas** (`PUT /api/explorer/file`, `POST /api/explorer/paste`, criação, renomeação e exclusão com auditoria)

---

## Etapa 4 — Autenticação Samba 4 AD DC, Primeiro Acesso e RBAC

> **Status:** Parcialmente iniciado (Bootstrap e sessão HMAC-SHA256 ativos; integração Samba AD e RBAC pendentes).

- [x] Sessão via cookie `HttpOnly` assinado com HMAC-SHA256 (`backend/app/core/security.py`)
- [x] Fluxo bootstrap `Administrator` / `opnserver` com endpoints `/api/auth/login`, `/me`, `/provisioning-status`, `/logout` e auditoria em `audit_logs` (`backend/app/api/auth.py`)
- [x] Endpoint `/api/auth/change-password` preparado com validações de complexidade e resposta `501` até o provisionamento do Samba AD
- [ ] Implementar autenticação real no **Samba 4 AD DC** (LDAPS / Kerberos), bloqueando explicitamente login com usuário `root` do Ubuntu Server 26.04
- [ ] Implementar **RBAC** baseado nos grupos do domínio (`Domain Admins`, `OPNSERVER ADMINS`, `SERVER OPERATORS`, `NETWORK ADMINS`, `ACCOUNT OPERATORS`, `FILESERVER ADMINS`) validado em toda rota
- [ ] Implementar integração completa do módulo **Active Directory** (`/api/ad`: domínio, usuários, grupos, OUs e computadores)

---

## Etapa 5 — Serviços de Rede (Samba Internal DNS & Kea DHCP)

> **Status:** Não iniciado no backend.

- [ ] Integrar **Samba Internal DNS** (`/api/dns`): consultar estado funcional real, listar/criar/remover zonas e gerenciar registros (`A`, `AAAA`, `CNAME`, `MX`, `NS`, `TXT`) com proteção para registros essenciais do AD
- [ ] Integrar **Kea DHCP** (`/api/dhcp`): serviço **desabilitado por padrão**, criação/edição de escopos (DNS primário pré-preenchido com IP do OPNServer), reservas MAC, concessões e ativação manual controlada

---

## Etapa 6 — File Server (Samba SMB/CIFS)

> **Status:** Parcialmente iniciado (consulta inicial de status `smbd` em `GET /api/explorer/fileserver`).

- [ ] Integrar **Samba SMB/CIFS** (`/api/file-server`): listar, criar, editar e remover compartilhamentos com confirmação explícita
- [ ] Integrar permissões dos compartilhamentos aos usuários e grupos do Samba AD respeitando permissões reais do filesystem Linux e bloqueando diretórios críticos do SO

---

## Etapa 7 — Nginx, Instalador, Atualização, Rollback, Testes e Documentação

> **Status:** Em andamento (Instalador de produção, Update, Rollback, Nginx HTTPS e Documentação concluídos e validados).

### Já desenvolvido
- [x] Instalador unificado de produção em Ubuntu Server 26.04 (`installer/install.sh` — validado em servidor real): Nginx HTTPS porta `8001` com certificado SSL autoassinado, proxy `/api/` → `127.0.0.1:8000`, SQLite (`dbopnserver`), serviço `opnserver-backend.service` (`apiopnserver` com hardening systemd), auditoria STEP 7 e geração de `/opt/opnserver-latest/log.txt`
- [x] Script de atualização em produção (`installer/update.sh`) com backup prévio (HTML, SQLite online `.backup` e Backend), aplicação de migrações pendentes e relatório `/opt/opnserver-latest/update-log.txt`
- [x] Script interativo de rollback (`installer/rollback.sh`) listando backups em `/var/www/backups/update-*/` e gerando `/opt/opnserver-latest/rollback-log.txt`
- [x] Documentação reorganizada em `docs/` (`docs/arquitetura/`, `docs/modulos/`, `docs/programs/notepad.md`, `docs/scripts/install.md`, `docs/scripts/update.md`, `docs/scripts/rollback.md`)

### Pendente
- [ ] Estruturar arquivos de configuração e permissões em `system/` (`systemd/`, `nginx/`, `permissions/`)
- [ ] Estruturar suíte de testes automatizados em `tests/` (unitários, API REST FastAPI, interface e validação funcional real em Ubuntu Server 26.04)
- [ ] Integrar provisionamento automatizado de Samba 4 AD DC, Samba Internal DNS, Kea DHCP (desabilitado) e Samba SMB/CIFS ao instalador final
