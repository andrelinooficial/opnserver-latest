# OPNServer

**Uma plataforma open-source para administração de servidores de infraestrutura Linux.**

O OPNServer é um projeto que tem como objetivo transformar uma instalação mínima do Ubuntu Server 26.04 em uma plataforma de gerenciamento de infraestrutura de rede, servidores e serviços corporativos, utilizando uma interface web moderna, intuitiva e inspirada na experiência administrativa do Windows Server.

A proposta é oferecer uma alternativa open-source para pequenas e médias empresas que necessitam de serviços de infraestrutura centralizados, como Active Directory, DNS, DHCP e compartilhamento de arquivos, sem depender de soluções proprietárias.

---

## 1. Visão geral

O OPNServer será desenvolvido como uma plataforma modular, com gerenciamento centralizado por interface web e integração direta com os serviços nativos do Linux.

A administração será realizada por meio de um painel web, permitindo configurar, monitorar e gerenciar os principais componentes de infraestrutura sem a necessidade de executar comandos manualmente no terminal para as operações comuns.

### Objetivos do projeto

- Simplificar a administração de servidores Linux.
- Disponibilizar serviços de infraestrutura corporativa em uma única plataforma.
- Oferecer uma experiência administrativa familiar aos profissionais que utilizam Windows Server.
- Priorizar tecnologias open-source e serviços nativos do Ubuntu Server 26.04.
- Centralizar a administração de usuários, grupos, computadores e recursos de rede.
- Permitir o gerenciamento seguro dos serviços por meio de uma API.
- Facilitar a implantação em ambientes de pequenas e médias empresas.

---

## 2. Tecnologias utilizadas

O projeto utilizará tecnologias consolidadas, priorizando estabilidade, segurança, compatibilidade e facilidade de manutenção.

| Componente | Tecnologia |
|---|---|
| Sistema operacional | Ubuntu Server 26.04 (Minimal) |
| Interface web | React + TypeScript |
| Biblioteca visual | Microsoft Fluent UI v9 |
| Ícones | Fluent System Icons |
| Backend | Python + FastAPI |
| Banco de dados | SQLite |
| Active Directory | Samba 4 AD DC |
| DNS | Samba Internal DNS |
| DHCP | Kea DHCP |
| File Server | Samba SMB/CIFS |
| Gerenciamento de serviços | systemd |
| Servidor web / Proxy reverso | Nginx |
| Comunicação | API REST |

### Diretrizes tecnológicas

- Utilizar Ubuntu Server 26.04 (Minimal) como sistema operacional base.
- Desenvolver a interface com React e TypeScript.
- Utilizar Fluent UI para manter uma experiência visual familiar ao ambiente Windows Server.
- Utilizar FastAPI para disponibilizar as operações administrativas por meio de uma API REST.
- Utilizar SQLite para armazenar configurações e dados internos da aplicação.
- Integrar os serviços diretamente ao sistema operacional.
- Gerenciar serviços Linux por meio do systemd.
- Não utilizar Docker como requisito para instalação ou funcionamento da V1.
- Evitar dependências e tecnologias desnecessárias.
- Priorizar ferramentas open-source e componentes com manutenção ativa.

---

## 3. Arquitetura geral

O OPNServer será dividido em três camadas principais:

### 3.1. Sistema operacional

Responsável pela execução dos serviços e pelo gerenciamento dos recursos do servidor.

Principais componentes:

- Ubuntu Server 26.04 (Minimal).
- Samba 4 AD DC.
- Samba Internal DNS.
- Kea DHCP.
- Samba SMB/CIFS.
- systemd.
- Nginx.

### 3.2. Backend

O backend será responsável pela comunicação entre a interface web e os serviços do sistema operacional.

Responsabilidades:

- Disponibilizar a API REST.
- Consultar informações do servidor.
- Administrar serviços e configurações.
- Integrar-se ao Samba AD.
- Gerenciar operações de DNS, DHCP e compartilhamentos.
- Validar operações antes de aplicá-las.
- Controlar permissões administrativas.
- Registrar operações relevantes em logs de auditoria.

O backend deverá executar operações privilegiadas por meio de mecanismos controlados, específicos e auditáveis.

Não será permitido que a interface web envie comandos arbitrários para execução no sistema operacional.

### 3.3. Frontend

A interface será desenvolvida em React + TypeScript utilizando Microsoft Fluent UI.

Responsabilidades:

- Apresentar o Dashboard.
- Disponibilizar os módulos administrativos.
- Exibir informações reais dos serviços.
- Permitir configurações de infraestrutura.
- Apresentar estados de funcionamento e erros.
- Comunicar-se exclusivamente com o backend por meio da API REST.

---

## 4. Estrutura funcional da V1

A primeira versão do OPNServer será composta pelos seguintes módulos:

| Módulo | Descrição |
|---|---|
| Dashboard | Visão geral do servidor e dos serviços |
| Active Directory | Gerenciamento do domínio, usuários, grupos, OUs e computadores |
| DNS | Administração de zonas e registros DNS |
| DHCP | Gerenciamento de escopos, reservas e concessões |
| File Server | Administração de compartilhamentos SMB/CIFS |
| Explorer | Navegação e gerenciamento controlado de arquivos e diretórios |
| Rede | Configuração das interfaces e parâmetros IPv4 |
| Sistema | Configurações gerais do servidor |
| Serviços | Monitoramento e gerenciamento de serviços systemd |
| Segurança | Autenticação, autorização e auditoria |

Todos os módulos deverão trabalhar com informações reais do sistema operacional e dos serviços integrados.

Não deverão existir funcionalidades simuladas ou dados fictícios apresentados como se fossem informações reais.

---

## 5. Autenticação e controle de acesso

A autenticação administrativa do OPNServer será integrada ao Samba Active Directory.

O Samba AD será a fonte central de identidade e autenticação da plataforma, evitando a criação de uma base independente de usuários administrativos locais.

### 5.1. Conta Administrator

A conta `Administrator` do Samba Active Directory será o superadministrador do OPNServer.

Essa conta deverá:

- Pertencer ao grupo `Domain Admins`.
- Ter acesso administrativo completo à plataforma.
- Possuir autorização para administrar todos os módulos.
- Gerenciar usuários, grupos e permissões.
- Executar operações administrativas disponibilizadas pelo OPNServer.

**Importante:** a conta `Administrator` do domínio não será o usuário `root` do Ubuntu Server 26.04.

Ela não terá UID 0, não compartilhará a identidade do usuário root e não receberá acesso irrestrito ao sistema operacional.

Sua equivalência ao root será exclusivamente no contexto das funcionalidades administrativas disponibilizadas pela aplicação.

### 5.2. Usuário root do Ubuntu Server 26.04

O usuário `root` continuará sendo a identidade administrativa nativa do sistema operacional.

Diretrizes:

- Permanecerá independente da conta Administrator do domínio.
- Não será utilizado para autenticação no painel web.
- Não deverá compartilhar senha com a conta Administrator.
- O acesso remoto direto por SSH como root deverá ser evitado.
- As operações privilegiadas deverão ser executadas por mecanismos específicos e controlados do backend.

### 5.3. RBAC — Role-Based Access Control

O OPNServer utilizará controle de acesso baseado em funções (RBAC), associado aos grupos do Samba Active Directory.

A aplicação deverá consultar a associação dos usuários aos grupos do domínio e aplicar as permissões correspondentes.

Grupos iniciais sugeridos:

| Grupo | Responsabilidade |
|---|---|
| Domain Admins | Administração completa do domínio e da plataforma |
| OPNSERVER ADMINS | Administração geral do OPNServer |
| SERVER OPERATORS | Operações gerais do servidor |
| NETWORK ADMINS | Administração de rede e serviços de rede |
| ACCOUNT OPERATORS | Administração de contas e grupos |
| FILESERVER ADMINS | Administração de compartilhamentos e arquivos |

Os grupos sugeridos poderão ser ajustados durante a implementação, desde que seja preservado o modelo de autorização centralizado no Active Directory.

A aplicação deverá permitir controlar o acesso aos módulos e às operações conforme as permissões atribuídas.

### 5.4. Provisionamento inicial e primeiro acesso

O processo inicial de instalação deverá preparar e provisionar o Samba Active Directory antes de liberar o acesso administrativo ao painel.

O fluxo inicial será:

1. Instalação do Ubuntu Server 26.04 e dos componentes necessários.
2. Preparação do ambiente e provisionamento do Samba AD.
3. Criação da conta inicial `Administrator` pelo provisionamento do domínio.
4. Disponibilização da tela de login.
5. Autenticação com as credenciais iniciais e liberação imediata do Dashboard.
6. Exibição de um alerta periódico no canto inferior direito (a cada 5 minutos) lembrando o usuário de alterar a senha inicial do `Administrator` até que a troca seja concluída.

Credenciais iniciais previstas:

- Usuário: `Administrator`
- Senha inicial: `opnserver`

Essa senha é pública e deverá ser tratada exclusivamente como credencial temporária de provisionamento.

O usuário poderá navegar e operar o painel normalmente antes da troca da senha, mas o sistema manterá o alerta periódico de segurança no canto inferior direito até que a senha inicial seja alterada no Samba AD (`initial_password_changed = 1`).

---

## 6. Active Directory — Samba 4

O módulo Active Directory será responsável pelo gerenciamento centralizado de identidades e recursos do domínio.

Tecnologia: Samba 4 AD DC.

Funcionalidades previstas:

- Provisionamento inicial do domínio.
- Consulta das informações do domínio.
- Gerenciamento de usuários.
- Criação, edição e desativação de contas.
- Redefinição de senhas.
- Gerenciamento de grupos.
- Associação e remoção de usuários dos grupos.
- Gerenciamento de Unidades Organizacionais (OUs).
- Gerenciamento de computadores associados ao domínio.
- Consulta de informações das contas.
- Integração com os demais módulos do OPNServer.

O módulo deverá utilizar as ferramentas e interfaces administrativas compatíveis com o Samba AD, respeitando as regras de segurança do serviço.

---

## 7. DNS — Samba Internal DNS

O serviço DNS será fornecido pelo próprio Samba Active Directory, utilizando o Samba Internal DNS.

O objetivo é manter a resolução de nomes integrada ao domínio e permitir o gerenciamento das zonas e registros por meio do painel.

Funcionalidades previstas:

- Consultar zonas DNS.
- Criar e remover zonas, conforme suporte do serviço.
- Consultar registros DNS.
- Criar registros.
- Editar registros.
- Remover registros.
- Gerenciar registros A, AAAA, CNAME, MX, NS e TXT, conforme compatibilidade.
- Consultar o estado do serviço DNS.
- Validar alterações antes de aplicá-las.

O módulo deverá preservar os registros necessários ao funcionamento do Active Directory.

Registros internos essenciais do domínio não poderão ser removidos ou alterados sem validações específicas.

---

## 8. DHCP — Kea DHCP

O serviço DHCP será implementado utilizando Kea DHCP.

O objetivo é disponibilizar gerenciamento de escopos, reservas e concessões por meio da interface web.

### 8.1. Funcionalidades previstas

- Consultar o estado do serviço.
- Criar e editar escopos DHCP.
- Configurar sub-redes.
- Definir intervalos de distribuição de endereços IP.
- Configurar gateway padrão.
- Configurar servidores DNS.
- Configurar domínio DNS.
- Definir tempo de concessão (lease time).
- Criar reservas por endereço MAC.
- Consultar concessões ativas.
- Consultar informações dos clientes DHCP.
- Ativar e desativar o serviço.

### 8.2. Ativação controlada

O Kea DHCP poderá ser instalado durante a preparação do ambiente, mas deverá permanecer desabilitado por padrão.

O serviço somente poderá ser ativado após uma ação explícita do administrador.

Regras obrigatórias:

- Não iniciar o DHCP automaticamente após a instalação.
- Não ativar o serviço sem a existência de pelo menos um escopo válido.
- Exigir configuração dos parâmetros necessários antes da ativação.
- Validar a sub-rede, o intervalo de endereços e os parâmetros de rede.
- Verificar conflitos de configuração antes de aplicar alterações.
- Não sobrescrever configurações existentes sem autorização.
- Exibir claramente o estado do serviço.

### 8.3. Integração com DNS e Active Directory

O DNS primário deverá ser preenchido inicialmente com o endereço IP do próprio OPNServer, permitindo que os clientes utilizem o DNS integrado ao Active Directory.

O administrador poderá confirmar ou alterar esse endereço.

Parâmetros previstos:

| Parâmetro | Comportamento |
|---|---|
| Sub-rede | Configurada pelo administrador |
| IP inicial | Configurado pelo administrador |
| IP final | Configurado pelo administrador |
| Gateway | Configurado pelo administrador |
| DNS primário | IP do OPNServer como valor inicial |
| DNS secundário | Opcional |
| Domínio DNS | Domínio configurado no ambiente |
| Lease time | Configurável |

Antes de recomendar a ativação do DHCP, o backend deverá validar se:

- O endereço indicado como DNS primário pertence ao OPNServer.
- O Samba Internal DNS está operacional.
- A configuração do escopo é válida.
- Não existem conflitos identificados nos parâmetros configurados.

O sistema deverá apresentar mensagens claras quando alguma validação impedir a ativação.

---

## 9. File Server — Samba SMB/CIFS

O módulo File Server será responsável pelo gerenciamento de compartilhamentos de arquivos em rede.

Tecnologia: Samba SMB/CIFS integrado ao Active Directory.

Funcionalidades previstas:

- Criar compartilhamentos.
- Editar configurações dos compartilhamentos.
- Remover compartilhamentos mediante confirmação.
- Definir caminhos dos diretórios.
- Configurar permissões de acesso.
- Integrar permissões aos usuários e grupos do domínio.
- Consultar compartilhamentos ativos.
- Consultar configurações dos recursos compartilhados.
- Verificar o estado do serviço Samba.

O gerenciamento deverá respeitar as permissões reais do sistema de arquivos Linux.

O módulo não deverá permitir que configurações administrativas da interface comprometam os diretórios ou arquivos críticos do sistema operacional.

---

## 10. Linux Explorer

O Linux Explorer será uma interface web para navegação e gerenciamento controlado dos arquivos e diretórios do servidor.

A experiência deverá ser semelhante a um explorador de arquivos, permitindo administrar os diretórios autorizados sem utilizar diretamente o terminal.

### Funcionalidades previstas

- Navegar por diretórios autorizados.
- Visualizar arquivos e pastas.
- Exibir o caminho atual.
- Consultar tamanho dos arquivos.
- Consultar proprietário e grupo.
- Consultar permissões Linux.
- Criar diretórios.
- Criar arquivos.
- Renomear arquivos e diretórios.
- Excluir arquivos e diretórios mediante confirmação.
- Visualizar arquivos de texto.
- Exibir mensagens de erro e permissões insuficientes.

### Regras de segurança

O Explorer deverá respeitar as permissões reais do Linux e aplicar uma política de diretórios permitidos.

Requisitos obrigatórios:

- Não permitir acesso arbitrário ao filesystem.
- Restringir os caminhos acessíveis conforme política definida.
- Proteger diretórios e arquivos críticos.
- Bloquear acesso não autorizado a `/etc`, `/root` e outros caminhos sensíveis.
- Prevenir ataques de path traversal.
- Validar os caminhos no backend, não apenas na interface.
- Não permitir operações que ultrapassem os diretórios autorizados.
- Registrar operações relevantes em auditoria.
- Exigir confirmação para operações destrutivas.

A interface web não deverá executar operações de arquivos com privilégios irrestritos.

---

## 11. Configurações de rede

O módulo de rede permitirá administrar as interfaces de rede do Ubuntu Server 26.04 por meio de uma interface semelhante às propriedades IPv4 do Windows.

### Funcionalidades previstas

- Listar interfaces de rede disponíveis.
- Consultar estado das interfaces.
- Consultar endereço IP atual.
- Consultar máscara de rede.
- Consultar gateway.
- Consultar servidores DNS.
- Alternar entre configuração DHCP e IP estático.
- Configurar endereço IPv4.
- Configurar máscara de rede.
- Configurar gateway padrão.
- Configurar DNS primário.
- Configurar DNS secundário.
- Aplicar configurações de rede.

### Configuração IPv4

A interface deverá apresentar campos equivalentes aos encontrados nas propriedades de configuração IPv4:

| Campo | Descrição |
|---|---|
| Interface | Interface de rede selecionada |
| Obter IP automaticamente | DHCP |
| Endereço IP | Endereço IPv4 |
| Máscara de sub-rede | Máscara da rede |
| Gateway padrão | Rota padrão |
| DNS primário | Primeiro servidor DNS |
| DNS secundário | Segundo servidor DNS |

### Segurança e rollback

Alterações de rede podem interromper a conexão administrativa com o servidor.

Por isso, a implementação deverá possuir um mecanismo de proteção contra perda de conectividade.

Requisitos obrigatórios:

1. Consultar e armazenar a configuração atual antes de alterá-la.
2. Validar os parâmetros informados.
3. Preparar a nova configuração.
4. Aplicar a alteração de forma controlada.
5. Verificar a conectividade após a aplicação.
6. Exigir confirmação da alteração.
7. Executar rollback automático caso a conectividade não seja confirmada dentro do prazo definido.

O sistema deverá utilizar um único gerenciador de rede compatível com a arquitetura definida para o Ubuntu Server 26.04, evitando conflitos entre diferentes ferramentas de gerenciamento.

---

## 12. Configurações gerais do sistema

O módulo de configurações gerais permitirá administrar parâmetros básicos do servidor.

### Funcionalidades previstas

- Consultar nome do servidor.
- Consultar versão do Ubuntu Server 26.04.
- Consultar informações de hardware.
- Consultar processador e memória.
- Consultar armazenamento.
- Configurar nome do servidor, quando permitido.
- Configurar data e hora.
- Configurar fuso horário.
- Configurar sincronização NTP.
- Personalizar o wallpaper do painel web.

### Data e hora

O fuso horário inicial deverá ser:

`America/Sao_Paulo`

O sistema deverá permitir consultar e configurar data, hora e sincronização NTP, utilizando mecanismos nativos do Ubuntu Server 26.04.

### Wallpaper

O painel deverá permitir personalizar o papel de parede da interface administrativa.

A personalização deverá afetar somente a interface web, sem modificar o funcionamento do sistema operacional.

---

## 13. Dashboard

O Dashboard será a tela principal do OPNServer após a autenticação.

Deverá apresentar informações reais e atualizadas do servidor.

### Informações previstas

- Nome do servidor.
- Endereço IP.
- Versão do Ubuntu Server 26.04.
- Tempo de atividade (uptime).
- Uso de CPU.
- Uso de memória RAM.
- Utilização do armazenamento.
- Interfaces de rede.
- Estado dos serviços.
- Informações do domínio.
- Situação dos serviços DNS e DHCP.
- Estado do File Server.

### Monitoramento dos serviços

O Dashboard deverá apresentar o estado real dos serviços integrados, utilizando informações do systemd e verificações específicas de funcionamento quando necessário.

Estados previstos:

- Ativo.
- Inativo.
- Parado.
- Falha.
- Não configurado.

O estado de um serviço não deverá ser considerado saudável apenas porque seu processo está em execução. Sempre que possível, deverão existir verificações funcionais específicas.

---

## 14. Gerenciamento de serviços

O OPNServer deverá possuir uma camada centralizada para consultar e administrar os serviços Linux.

A integração será realizada por meio do systemd.

Funcionalidades previstas:

- Consultar serviços disponíveis.
- Consultar estado dos serviços.
- Iniciar serviços.
- Parar serviços.
- Reiniciar serviços.
- Habilitar inicialização automática.
- Desabilitar inicialização automática.
- Consultar informações de falha.
- Consultar logs relevantes.

O gerenciamento deverá ser limitado aos serviços autorizados pela aplicação.

Não será permitido utilizar a interface web como terminal genérico para executar comandos arbitrários.

---

## 15. Segurança da plataforma

A segurança deverá ser considerada desde o início do desenvolvimento.

### Diretrizes obrigatórias

- Autenticação centralizada no Samba Active Directory.
- RBAC baseado em grupos do domínio.
- Separação entre Administrator do AD e root do Ubuntu Server 26.04.
- Alerta periódico de segurança enquanto a senha inicial do `Administrator` não for alterada.
- Proteção das credenciais e segredos.
- Comunicação segura por HTTPS.
- Validação de entradas no backend.
- Controle de sessão e autenticação.
- Proteção contra CSRF, XSS e outras vulnerabilidades aplicáveis.
- Controle de acesso por módulo e operação.
- Registro de operações administrativas.
- Execução privilegiada por mecanismos controlados.
- Proteção dos arquivos de configuração.
- Não executar comandos arbitrários recebidos do frontend.
- Não permitir acesso irrestrito ao sistema de arquivos.
- Validar alterações antes de aplicá-las.
- Exigir confirmação para operações destrutivas.

### Auditoria

Operações administrativas relevantes deverão ser registradas.

Sempre que aplicável, os registros deverão conter:

- Usuário responsável.
- Data e hora.
- Operação realizada.
- Módulo envolvido.
- Resultado da operação.
- Informações necessárias para rastreabilidade.

As informações sensíveis, como senhas e tokens, nunca deverão ser registradas em texto aberto nos logs.

---

## 16. Banco de dados

O banco de dados interno da aplicação será SQLite.

Será utilizado para armazenar informações próprias do OPNServer, como:

- Configurações da aplicação.
- Preferências da interface.
- Parâmetros internos.
- Configurações de módulos.
- Informações de auditoria.
- Metadados necessários ao funcionamento da plataforma.

O SQLite não será utilizado como substituto do Active Directory.

Usuários, grupos e autenticação do domínio deverão permanecer sob responsabilidade do Samba AD.

O backend deverá utilizar migrações versionadas e mecanismos seguros de acesso ao banco.

---

## 17. Estrutura de diretórios sugerida

A organização deverá separar frontend, backend, configurações, módulos e documentação.

Estrutura inicial sugerida:

```text
opnserver/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── modules/
│   │   ├── services/
│   │   ├── hooks/
│   │   └── routes/
│   └── package.json
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── integrations/
│   │   ├── security/
│   │   └── main.py
│   └── requirements.txt
│
├── installer/
│   ├── install.sh
│   ├── update.sh
│   └── rollback.sh
│
├── system/
│   ├── systemd/
│   ├── nginx/
│   └── permissions/
│
├── database/
│   └── migrations/
│
├── docs/
│   ├── arquitetura/
│   ├── modulos/
│   ├── programs/
│   └── scripts/
│
├── tests/
│
├── progress.md
├── README.md
└── LICENSE
```

A estrutura poderá evoluir conforme as necessidades reais do projeto, preservando a separação de responsabilidades.

---

## 18. Etapas de desenvolvimento

O desenvolvimento será realizado de forma incremental, com módulos independentes e integração progressiva.

A ordem oficial de implementação da V1 será:

### Etapa 1 — Login e autenticação administrativa

- Preparar a arquitetura de autenticação.
- Integrar a autenticação ao Samba Active Directory.
- Implementar o fluxo de primeiro acesso com alerta periódico para alteração da senha inicial.
- Implementar controle de sessão.
- Implementar RBAC baseado em grupos do domínio.
- Garantir a separação entre Administrator e root.

### Etapa 2 — Interface, layout e Dashboard

- Criar a estrutura visual do painel.
- Implementar navegação lateral.
- Implementar cabeçalho e identificação do servidor.
- Criar componentes reutilizáveis.
- Implementar Dashboard.
- Integrar informações reais do sistema.
- Criar indicadores visuais para o estado dos serviços.

### Etapa 3 — Preparação e configuração geral do Ubuntu Server 26.04

- Preparar a instalação mínima.
- Identificar hardware e interfaces.
- Configurar serviços básicos.
- Implementar gerenciamento de rede.
- Implementar data, hora e NTP.
- Implementar gerenciamento controlado de serviços.
- Preparar os mecanismos de privilégios do backend.

### Etapa 4 — Active Directory

- Preparar o provisionamento Samba AD.
- Configurar domínio.
- Implementar consulta de informações.
- Implementar gerenciamento de usuários.
- Implementar gerenciamento de grupos.
- Implementar Unidades Organizacionais.
- Implementar gerenciamento de computadores.
- Integrar autenticação e RBAC.

### Etapa 5 — DNS

- Integrar Samba Internal DNS.
- Consultar zonas.
- Consultar registros.
- Criar e editar registros.
- Remover registros com validações.
- Validar funcionamento do DNS.

### Etapa 6 — DHCP

- Instalar e integrar Kea DHCP.
- Manter o serviço desabilitado por padrão.
- Implementar criação e edição de escopos.
- Implementar configuração de parâmetros de rede.
- Implementar reservas.
- Consultar concessões.
- Validar configurações.
- Implementar ativação manual e controlada.

### Etapa 7 — File Server

- Integrar Samba SMB/CIFS.
- Implementar criação de compartilhamentos.
- Implementar edição e remoção.
- Integrar permissões aos grupos do AD.
- Validar acesso aos compartilhamentos.

### Etapa 8 — Explorer Linux

- Implementar navegação por diretórios autorizados.
- Exibir informações de arquivos e pastas.
- Implementar operações de gerenciamento.
- Respeitar permissões Linux.
- Implementar proteção de caminhos.
- Implementar auditoria das operações.

### Etapa 9 — Configurações gerais e integração

- Consolidar configurações do sistema.
- Integrar módulos.
- Implementar personalização do painel.
- Melhorar monitoramento.
- Revisar experiência de administração.
- Validar consistência entre os módulos.

### Etapa 10 — Segurança, testes e instalador final

- Revisar permissões.
- Revisar autenticação e autorização.
- Testar operações privilegiadas.
- Testar rollback de rede.
- Testar ativação do DHCP.
- Testar integração AD/DNS.
- Realizar testes de segurança.
- Preparar instalador.
- Documentar instalação e recuperação.
- Preparar versão inicial estável.

---

## 19. Diretrizes obrigatórias para desenvolvimento com IA

O desenvolvimento poderá utilizar agentes de IA como apoio à implementação, análise e manutenção do código.

Para preservar a arquitetura e a consistência do projeto, as seguintes regras deverão ser respeitadas:

1. Analisar a estrutura e o código existente antes de realizar alterações.
2. Não modificar a arquitetura sem avaliar o impacto e obter autorização.
3. Não substituir tecnologias definidas neste README sem autorização.
4. Priorizar soluções open-source.
5. Não adicionar dependências desnecessárias.
6. Não criar funcionalidades simuladas ou dados fictícios.
7. Não duplicar funcionalidades existentes.
8. Preservar compatibilidade com Ubuntu Server 26.04.
9. Implementar operações reais e verificáveis.
10. Testar as funcionalidades implementadas.
11. Atualizar a documentação após mudanças relevantes.
12. Não executar operações destrutivas sem autorização.
13. Não permitir execução arbitrária de comandos enviados pelo frontend.
14. Não conceder privilégios root irrestritos ao processo web.
15. Utilizar operações privilegiadas específicas, controladas e auditáveis.
16. Manter Samba AD como fonte central de autenticação.
17. Preservar a separação entre Administrator do domínio e root Unix.
18. Manter o RBAC associado aos grupos do Active Directory.
19. Manter o DHCP desabilitado até a ativação manual e a validação de um escopo.
20. Implementar rollback nas alterações de rede.
21. Restringir o Linux Explorer aos diretórios autorizados.
22. Validar operações sensíveis no backend.
23. Preservar configurações existentes e evitar sobrescritas sem autorização.
24. Não considerar uma tarefa concluída sem testes e validação funcional.

---

## 20. Critérios de conclusão da V1

A primeira versão será considerada funcional quando permitir:

- Instalar o OPNServer em uma instalação mínima do Ubuntu Server 26.04.
- Acessar o painel web por HTTPS.
- Autenticar utilizando o Samba Active Directory.
- Exigir alteração da senha inicial.
- Aplicar permissões administrativas com base nos grupos do domínio.
- Administrar usuários, grupos, OUs e computadores.
- Gerenciar zonas e registros DNS.
- Configurar escopos DHCP sem ativação automática.
- Ativar manualmente o DHCP após validação.
- Criar e administrar compartilhamentos SMB/CIFS.
- Navegar pelos diretórios Linux autorizados.
- Configurar parâmetros IPv4 com mecanismo de rollback.
- Consultar informações reais do servidor.
- Gerenciar serviços autorizados por meio do systemd.
- Administrar configurações gerais do sistema.
- Registrar operações administrativas relevantes.
- Executar as operações sem conceder privilégios irrestritos ao processo web.

---

## 21. Evolução futura

Após a consolidação da V1, o projeto poderá evoluir com novos módulos e funcionalidades.

Possibilidades futuras:

- Gerenciamento de backup e restauração.
- Monitoramento avançado.
- Relatórios de infraestrutura.
- Gerenciamento de firewall.
- Gerenciamento de VLANs.
- VPN e acesso remoto.
- Gerenciamento de certificados.
- Atualizações centralizadas.
- Notificações e alertas.
- Gerenciamento de múltiplos servidores.
- Integrações adicionais com serviços open-source.

Essas funcionalidades não fazem parte do escopo obrigatório da V1 e deverão ser avaliadas separadamente.

---

## 22. Filosofia do projeto

O OPNServer deverá ser desenvolvido com foco em simplicidade operacional, segurança e confiabilidade.

A interface web deverá facilitar a administração, mas não substituir os mecanismos nativos de segurança do Linux.

Os serviços deverão permanecer independentes e funcionais em suas respectivas tecnologias, enquanto o OPNServer atuará como uma camada de gerenciamento centralizada.

**O objetivo não é reinventar os serviços de infraestrutura, mas integrá-los em uma plataforma única, organizada e acessível.**

---

## 23. Documentação operacional e estado atual

- **Progresso do desenvolvimento:** [`progress.md`](progress.md)
- **Instalação em produção (Ubuntu Server 26.04):** [`docs/scripts/install.md`](docs/scripts/install.md) (`installer/install.sh`)
- **Atualização do servidor:** [`docs/scripts/update.md`](docs/scripts/update.md) (`installer/update.sh`)
- **Rollback interativo:** [`docs/scripts/rollback.md`](docs/scripts/rollback.md) (`installer/rollback.sh`)
- **Módulos e programas:** [`docs/modulos/`](docs/modulos/) e [`docs/programs/notepad.md`](docs/programs/notepad.md)

---

**OPNServer — Administração de infraestrutura Linux de forma simples, centralizada e open-source.**