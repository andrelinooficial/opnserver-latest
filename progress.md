# OPNServer — Progresso de Desenvolvimento (V1)

Este documento acompanha o estado atual e as próximas etapas do projeto **OPNServer**, alinhado ao [README.md](README.md), às skills em [.agent/skills/](.agent/skills/) e à proposta de implantação do [Instalador Frontend](../opnserver-utils/scripts/Instalador%20Frontend/README.md).

---

## Etapa 1 — Desenvolvimento Frontend (React + TypeScript + Microsoft Fluent UI v9)

> **Status:** Em fase final de construção da interface (build `tsc && vite build` validado com sucesso).

### Já desenvolvido
- [x] Estrutura base do projeto em `frontend/` (`React 18`, `TypeScript`, `Vite`, `@fluentui/react-components` v9, `@fluentui/react-icons`, `react-router-dom`)
- [x] Ativos visuais da V1 organizados em `frontend/public/images/` (`background.jpg`, `background-lock.jpg`, `logon.jpg`, ícones SVG dos módulos)
- [x] Roteamento inicial protegido por estado de sessão (`frontend/src/routes/AppRoutes.tsx`)
- [x] Tela de Login estilo Windows Server (`frontend/src/pages/LoginPage.tsx`)
- [x] Shell Desktop administrativo com barra de tarefas, ícones arrastáveis, seleção em grade, menu de contexto e menu iniciar (`DesktopLayout.tsx`, `StartMenu.tsx`, `ModuleWindow.tsx`, `ModuleIcon.tsx`, `useDesktopState.ts`)
- [x] Registro central de módulos (`frontend/src/modules/registry.ts`) e indicador visual de status (`ServiceStatusBadge.tsx`)
- [x] Views iniciais dos módulos:
  - [x] Gerenciador do Servidor / Dashboard (`ServerManagerView.tsx`)
  - [x] Active Directory (`ActiveDirectoryView.tsx`)
  - [x] DNS (`DnsManagerView.tsx`)
  - [x] Linux Explorer (`ExplorerView.tsx`)
  - [x] Rede IPv4 (`NetworkView.tsx`)
  - [x] Serviços systemd (`ServicesView.tsx`)
  - [x] Sistema (`SystemView.tsx`)
  - [x] Gerenciador de Tarefas / Monitoramento (`TaskManagerView.tsx`)
- [x] Cliente HTTP base (`frontend/src/services/apiClient.ts`) e clientes de serviço (`adService.ts`, `dnsService.ts`, `explorerService.ts`, `monitoringService.ts`, `networkService.ts`, `systemdService.ts`, `systemService.ts`)

### Pendente para concluir o Frontend
- [ ] Implementar módulo **DHCP Server (Kea DHCP)** (`modules/dhcp/` + `services/dhcpService.ts`: escopos, DNS primário pré-preenchido com IP do servidor, reservas MAC, concessões, validações e ativação manual controlada)
- [ ] Implementar módulo **File Server (Samba SMB/CIFS)** (`modules/file-server/` + `services/fileServerService.ts` + registro em `registry.ts`: compartilhamentos, permissões integradas ao AD e confirmação de remoção)
- [ ] Implementar módulo **Segurança e Auditoria** (`modules/security/` + `services/securityService.ts`: consulta de logs de auditoria e políticas)
- [ ] Implementar tela/fluxo obrigatório de **troca de senha no primeiro acesso** (`Administrator` / `opnserver` bloqueando o Dashboard até a alteração)
- [ ] Integrar `useAuth.tsx` com a API real de autenticação do FastAPI (removendo a validação temporária hardcoded no frontend)
- [ ] Aplicar **RBAC** na interface (filtrar/desabilitar módulos e ações conforme grupos do Samba AD)
- [ ] Padronizar os **5 estados oficiais de serviços** (`Ativo`, `Inativo`, `Parado`, `Falha`, `Não configurado`) em `systemdService.ts` e `ServiceStatusBadge.tsx`
- [ ] Corrigir rota duplicada `/api` em `systemdService.ts` (`/api/services` → `/services`, pois `apiClient.ts` já prefixa `/api`)
- [ ] Revisar/remover `TerminalView.tsx` e `terminalService.ts` (diretriz de segurança da V1 proíbe terminal genérico ou execução de comandos arbitrários pelo frontend)
- [ ] Implementar fluxo visual de confirmação e feedback de **rollback automático de rede** em `NetworkView.tsx`
- [ ] Exigir diálogos de confirmação explícita em todas as operações destrutivas (exclusões no Explorer, DNS, File Server, parada/reinício de serviços críticos)

---

## Etapa 2 — Banco de Dados (SQLite + SQLAlchemy + Migrations)

> **Status:** Não iniciado (estrutura `database/` e `backend/` ainda não criadas).

- [x] Criar estrutura `database/migrations/` para versionamento do esquema SQLite (`001_initial_schema.sql`)
- [x] Criar script de preparação e segurança do SQLite para Ubuntu Server 26.04 (`installer/scripts/setup-sqlite.sh`)
- [x] Configurar engine SQLite e gestão de sessão por requisição em `backend/app/core/` com `PRAGMA foreign_keys = ON`, `busy_timeout` e modo WAL (`config.py`, `database.py`)
- [ ] Criar modelo e migração para **configurações da aplicação e preferências de interface** (`app_settings`, ex.: wallpaper do painel, fuso horário `America/Sao_Paulo`)
- [ ] Criar modelo e migração para **estado de provisionamento e primeiro acesso** (`provisioning_state` — controle de troca obrigatória da senha inicial sem armazenar senhas em texto aberto)
- [ ] Criar modelo e migração para **snapshots de configuração de rede** (`network_snapshots` para suporte ao rollback automático)
- [ ] Criar modelo e migração para **logs de auditoria imutáveis** (`audit_logs`: usuário responsável, data/hora UTC, operação, módulo, resultado, rastreabilidade, índices em `created_at`, `module`, `username`)
- [ ] Garantir fronteira arquitetural: nenhuma tabela local de usuários, senhas ou grupos substituindo o Samba AD

---

## Etapa 3 — Backend Core e Integração FastAPI com o Linux

> **Status:** Não iniciado.

- [x] Criar estrutura inicial em `backend/app/` (`api/`, `core/`, `models/`, `schemas/`, `main.py`), `backend/requirements.txt` e script de implantação `installer/scripts/setup-backend.sh` (expandir `services/`, `integrations/`, `security/`)
- [ ] Definir mecanismos de execução privilegiada controlada e auditável em `system/permissions/` (processo FastAPI sem `root` irrestrito; zero comandos arbitrários vindos do frontend)
- [ ] Implementar coleta real de métricas e informações do servidor em `integrations/` + `services/` (hostname, versão do Ubuntu Server 26.04, uptime, CPU, memória RAM, armazenamento e interfaces de rede)
- [ ] Implementar gerenciamento de **Sistema** (nome do servidor, data/hora, fuso `America/Sao_Paulo`, sincronização NTP nativa do Ubuntu Server 26.04, personalização de wallpaper)
- [ ] Implementar integração controlada com **systemd** (`/api/services`: `start`, `stop`, `restart`, `enable`, `disable`, falhas e logs apenas para lista de serviços autorizados + verificações funcionais reais)
- [ ] Implementar gerenciamento de **Rede IPv4** com gerenciador único do Ubuntu Server 26.04 (`/api/network`: snapshot prévio, validação de parâmetros, aplicação controlada, confirmação e **rollback automático** por timeout)
- [ ] Garantir registro de auditoria em todas as operações administrativas relevantes

---

## Etapa 4 — Autenticação Samba 4 AD DC, Primeiro Acesso e RBAC

> **Status:** Não iniciado.

- [ ] Implementar autenticação integrada ao **Samba 4 AD DC** (Kerberos/LDAP), bloqueando explicitamente login com usuário `root` do Ubuntu Server 26.04
- [ ] Implementar controle de sessão segura e proteção contra CSRF/XSS
- [ ] Implementar trava de **primeiro acesso** na API: bloquear endpoints administrativos enquanto `Administrator` não alterar a senha temporária `opnserver`
- [ ] Implementar **RBAC** baseado nos grupos do domínio (`Domain Admins`, `OPNSERVER ADMINS`, `SERVER OPERATORS`, `NETWORK ADMINS`, `ACCOUNT OPERATORS`, `FILESERVER ADMINS`) validado em toda rota
- [ ] Implementar integração completa do módulo **Active Directory** (`/api/ad`: consulta do domínio, criação/edição/desativação de usuários, redefinição de senhas, grupos e associação de membros, OUs e computadores)

---

## Etapa 5 — Serviços de Rede (Samba Internal DNS & Kea DHCP)

> **Status:** Não iniciado.

- [ ] Integrar **Samba Internal DNS** (`/api/dns`): consultar estado funcional real, listar/criar/remover zonas e gerenciar registros (`A`, `AAAA`, `CNAME`, `MX`, `NS`, `TXT`)
- [ ] Implementar trava de proteção para impedir remoção ou alteração indevida de registros internos essenciais do Active Directory
- [ ] Integrar **Kea DHCP** (`/api/dhcp`): garantir serviço **desabilitado por padrão** após instalação
- [ ] Implementar criação/edição de escopos DHCP (sub-rede, faixa de IPs, gateway, DNS primário pré-preenchido com IP do OPNServer, DNS secundário, domínio DNS, lease time)
- [ ] Implementar reservas por endereço MAC e consulta de concessões ativas (*leases*)
- [ ] Implementar ativação manual controlada do Kea DHCP (bloquear se não houver escopo válido, se houver conflitos ou se o Samba Internal DNS não estiver operacional)

---

## Etapa 6 — File Server (Samba SMB/CIFS) e Linux Explorer

> **Status:** Não iniciado.

- [ ] Integrar **Samba SMB/CIFS** (`/api/file-server`): listar, criar, editar e remover compartilhamentos com confirmação explícita
- [ ] Integrar permissões dos compartilhamentos aos usuários e grupos do Samba AD respeitando permissões reais do filesystem Linux
- [ ] Bloquear criação de compartilhamentos sobre diretórios críticos do SO (`/etc`, `/root`, `/bin`, `/sbin`, `/usr`, `/boot`, `/proc`, `/sys`, etc.)
- [ ] Integrar **Linux Explorer** (`/api/explorer`): navegação, criação de arquivos/pastas, renomeação, visualização de texto e exclusão com confirmação
- [ ] Implementar política de diretórios autorizados no backend com normalização de caminhos, prevenção de *path traversal*, respeito a permissões Linux e auditoria

---

## Etapa 7 — Nginx, Hardening, Testes e Instalador Final

> **Status:** Parcialmente iniciado (existe protótipo de instalador estático do frontend em `opnserver-utils/scripts/Instalador Frontend/`).

### Já desenvolvido (protótipo Alpha 0.1)
- [x] Documentação e script de implantação estática do frontend em Ubuntu Server 26.04 com Nginx + HTTPS autoassinado na porta `8001` (`opnserver-utils/scripts/Instalador Frontend/README.md` e `install.sh`)

### Pendente
- [ ] Configurar Nginx (`system/nginx/`) como proxy reverso HTTPS completo: servir o build estático do frontend (`dist/`) e encaminhar `/api/` para o FastAPI (sem expor FastAPI diretamente na rede)
- [ ] Criar units systemd e políticas de permissão em `system/systemd/` e `system/permissions/`
- [ ] Estruturar suíte de testes em `tests/`:
  - [ ] Testes unitários (validações IPv4/DHCP, bloqueio de caminhos no Explorer, proteção DNS do AD, RBAC)
  - [ ] Testes de API REST FastAPI (autenticação AD, rejeição de `root`, trava de primeiro acesso, RBAC `401`/`403`, auditoria sem senhas em texto aberto)
  - [ ] Testes de interface (logon, troca obrigatória de senha, confirmações destrutivas, estados de serviço)
  - [ ] Testes de integração e validação funcional real em **Ubuntu Server 26.04 (Minimal)** (rollback automático de rede, ativação controlada do DHCP, AD/DNS, File Server, Explorer e systemd)
- [ ] Construir instalador completo da plataforma em `installer/` (`scripts/`, `packages/`, `configuration/`) preparando Ubuntu Server 26.04 (Minimal), Samba 4 AD DC, Samba Internal DNS, Kea DHCP (desabilitado), Samba SMB/CIFS, Python/FastAPI, SQLite e Nginx
- [ ] Atualizar documentação final em `docs/` (`architecture/`, `development/`, `installation/`, `modules/`) e `README.md`
