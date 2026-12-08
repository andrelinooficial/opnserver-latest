# OPNServer

**Plataforma open-source para administração de infraestrutura corporativa em Linux, focada em pequenas e médias empresas (PMEs).**

O **OPNServer** transforma uma instalação mínima do **Ubuntu Server 26.04 LTS** em um servidor completo de infraestrutura gerenciado por uma interface web moderna, intuitiva e familiar a quem administra Windows Server — **eliminando a dependência de sistemas operacionais e licenças proprietárias**.

---

## Proposta

Pequenas e médias empresas precisam de serviços essenciais — como controle de domínio, DNS, DHCP, compartilhamento de arquivos e gestão centralizada de rede — sem os altos custos de licenciamento proprietário ou a complexidade de administrar tudo apenas via linha de comando.

O OPNServer entrega essa infraestrutura de forma integrada, auditável e nativa sobre serviços Linux consolidados, sem exigir Docker como pré-requisito.

---

## O que estamos construindo para a V1

### Núcleo de Infraestrutura e Domínio (em desenvolvimento)
- **Active Directory (Samba 4 AD DC):** provisionamento de domínio via assistente, gestão de usuários, grupos, OUs, computadores e RBAC.
- **DNS Interno (Samba Internal DNS):** gerenciamento de zonas e registros direto pelo painel.
- **Políticas de Grupo (GPO):** visualização e administração de políticas do domínio.
- **DHCP (Kea DHCP):** configuração de escopos, reservas e concessões IPv4.
- **File Server (Samba SMB/CIFS):** gerenciamento de compartilhamentos, permissões e integração com o Explorer.
- **Gerenciador de Serviços:** controle e status dos daemons do sistema via `systemd`.

### Base do Sistema e Ferramentas Administrativas (já integradas)
- **Gerenciador do Servidor e Assistente de Funções:** visão centralizada do servidor e fluxo guiado para adicionar funções.
- **Conexões de Rede (IPv4):** configuração persistente via Netplan (DHCP ou IP fixo) com pré-teste de conectividade (enlace, conflito de IP e gateway), rollback automático e sincronização de `/etc/hosts`.
- **Propriedades do Sistema:** leitura de hardware/SO e alteração de hostname sincronizada com `/etc/hosts`.
- **Segurança e Autenticação:** daemon privilegiado `opnserver-authd` (PAM local, sessões HTTP-only HMAC, auditoria de ações e proteção de privilégios sem `sudo` irrestrito).
- **Ferramentas do Painel:** Explorer de arquivos (com Lixeira), Terminal PTY via WebSocket, Monitoramento em tempo real, Bloco de Notas, Calculadora e Preferências de Interface.

---

## Stack Tecnológica

| Camada | Tecnologia |
| --- | --- |
| Sistema Operacional | Ubuntu Server 26.04 LTS (Minimal) |
| Frontend | React + TypeScript + Microsoft Fluent UI v9 |
| Backend | Python + FastAPI + Uvicorn (`127.0.0.1:8000`) |
| Proxy / HTTPS | Nginx (`:8001` TLS) |
| Banco Interno | SQLite (modo WAL) |
| Daemon Privilegiado | `opnserver-authd` (socket Unix + PAM + Netplan) |
| Serviços de Rede / Domínio (V1) | Samba 4 AD DC, Samba Internal DNS, Kea DHCP, Samba SMB/CIFS, `systemd` |

---

## Instalação Rápida (Produção)

Em um **Ubuntu Server 26.04 (Minimal)** limpo, execute como `root` (`sudo`):

```bash
curl -fsSL https://opnserver.com.br/install.sh | sudo bash
```

Após concluir, acesse o painel web em:
- **URL:** `https://<IP_DO_SERVIDOR>:8001`
- **Usuário inicial:** `opnserver` / **Senha inicial:** gerada aleatoriamente (10 caracteres) na execução do `install.sh` e exibida apenas no terminal

### Atualização e Recuperação
```bash
# Atualizar para a versão mais recente (com backup automático pré-update)
sudo bash /opt/opnserver-latest/installer/update.sh

# Restaurar um backup anterior em caso de incidente (sem alterar o Samba)
sudo bash /opt/opnserver-latest/installer/rollback.sh
```

---

## Estrutura do Projeto

```text
opnserver-latest/
├── app/                # Build estático de produção do frontend (publicado em /var/www/html)
├── backend/            # API FastAPI, modelos SQLite e serviços
├── database/           # Migrações SQLite
├── docs/               # Documentação técnica organizada por domínio
│   ├── OPNArchitec/    # Arquitetura, stack, rede IPv4 e SQLite
│   ├── OPNModules/     # Módulos do servidor (AD, DNS, DHCP, Network, Explorer, etc.)
│   ├── OPNScripts/     # Guias de install.sh, update.sh e rollback.sh
│   ├── OPNSec/         # Segurança e auditoria
│   └── OPNTools/       # Aplicativos internos do desktop
├── frontend/           # Código-fonte React + TypeScript + Fluent UI
├── installer/          # Scripts oficiais install.sh, update.sh e rollback.sh
└── system/             # Units systemd, perfil PAM e daemon opnserver-authd
```

---

## Documentação

- **Instalação, Atualização e Rollback:** [`docs/OPNScripts/install.md`](docs/OPNScripts/install.md) · [`docs/OPNScripts/update.md`](docs/OPNScripts/update.md) · [`docs/OPNScripts/rollback.md`](docs/OPNScripts/rollback.md)
- **Arquitetura:** [`docs/OPNArchitec/backend-python.md`](docs/OPNArchitec/backend-python.md) · [`docs/OPNArchitec/FrontEnd.md`](docs/OPNArchitec/FrontEnd.md) · [`docs/OPNArchitec/SQLite.md`](docs/OPNArchitec/SQLite.md) · [`docs/OPNArchitec/rede-ipv4.md`](docs/OPNArchitec/rede-ipv4.md)
- **Módulos e Segurança:** [`docs/OPNModules/Authenticator.md`](docs/OPNModules/Authenticator.md) · [`docs/OPNSec/audit-login.md`](docs/OPNSec/audit-login.md)
- **Ferramentas do Sistema:** [`docs/OPNTools/Notepad.md`](docs/OPNTools/Notepad.md) · [`docs/OPNTools/OPNCalc.md`](docs/OPNTools/OPNCalc.md)
