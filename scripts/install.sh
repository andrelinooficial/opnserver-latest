#!/usr/bin/env bash
#
# OPNServer - Instalador Unificado de Produção (Ubuntu Server 26.04 LTS Minimal)
# Padrão Aud002:
#   - Encapsulado em main() (proteção contra pipe truncado)
#   - Trava de concorrência (flock) + diretório temporário privado (0700)
#   - STEP 0: Preflight somente leitura (root, SO, disco, RAM, portas, rede, NTP)
#   - STEP 1: Dependências APT base (sem git em produção, inclui acl)
#   - STEP 2: Identidades, grupos e diretórios (antes dos serviços systemd)
#   - STEP 3: Staging atômico (/opt/opnserver/releases/vX.Y.Z) + .venv offline (wheelhouse)
#   - STEP 4: Banco SQLite transacional (sqlite3 -bail + WAL + integrity_check)
#   - STEP 5: Nginx HTTPS :8001, TLS, logrotate, journald e perfil UFW
#   - STEP 6: Ativação atômica (/opt/opnserver/current), CLI opnserver, authd + polling /api/health
#   - STEP 7: Relatório auditável (/var/log/install_opnserver_*.log) e resumo final
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# Constantes Globais
# ---------------------------------------------------------------------------
DEFAULT_REPO_SLUG="andrelinooficial/opnserver-latest"
DEFAULT_MANIFEST_BASE="https://opnserver.com.br/releases"
GITHUB_API_BASE="https://api.github.com/repos/${DEFAULT_REPO_SLUG}"
GITHUB_WEB_BASE="https://github.com/${DEFAULT_REPO_SLUG}"

RELEASES_ROOT="/opt/opnserver/releases"
CURRENT_LINK="/opt/opnserver/current"
CLI_BIN="/usr/local/bin/opnserver"

WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"

SSL_DIR="/etc/nginx/ssl"
SSL_CERT="${SSL_DIR}/opnserver.crt"
SSL_KEY="${SSL_DIR}/opnserver.key"
NGINX_SITE="/etc/nginx/sites-available/opnserver"
NGINX_LINK="/etc/nginx/sites-enabled/opnserver"

DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_GROUP="dbopnserver"
DB_USER="dbopnserver"
API_USER="apiopnserver"

ENV_DIR="/etc/opnserver"
ENV_FILE="${ENV_DIR}/backend.env"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"
AUTHD_SERVICE="opnserver-authd.service"
AUTHD_SOCK="/run/opnserver-auth/auth.sock"

LISTEN_HOST="127.0.0.1"
LISTEN_PORT="8000"
HTTPS_PORT="8001"

LOCAL_ADMIN_USER="opnserver"
LOCAL_ADMIN_GROUP="opnadmin"

LOCK_FILE="/run/opnserver-install.lock"
TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
LOG_FILE="/var/log/install_opnserver_${TIMESTAMP}.log"

# Opções de CLI
OPT_CHANNEL="stable"
OPT_VERSION=""
OPT_BRANCH=""
OPT_SOURCE_DIR=""
OPT_FORCE_REMOTE=0
OPT_DRY_RUN=0
OPT_RESET_ADMIN_PASSWORD=0

# Estado compartilhado entre etapas (persistido via STATE_FILE fora de subshells)
WORK_DIR=""
DETAIL_LOG=""
STATE_FILE=""
RELEASE_VERSION=""
RELEASE_DIR=""
PREV_RELEASE=""
RESOLVED_SOURCE_DIR=""
SERVER_IP=""
LOCAL_ADMIN_PASS=""
ADMIN_PASSWORD_CHANGED=0
IS_EXISTING_INSTALL=0
HAS_ERROR=0
HAS_WARNING=0
APT_UPDATED=0
VERIFY_REPORT=""

declare -A STEP_STATUS
declare -A STEP_NAME
declare -A STEP_NOTES

# ---------------------------------------------------------------------------
# Utilitários de Log, Estado e Limpeza
# ---------------------------------------------------------------------------
usage() {
    cat <<'EOF'
OPNServer - Instalador Oficial (Ubuntu Server 26.04 LTS Minimal)

Uso:
  sudo bash install.sh [opções]
  curl -fsSL https://opnserver.com.br/install.sh | sudo bash -s -- [opções]

Opções:
  --version <tag>          Instala uma release específica (ex.: v1.0.0 ou v1.0.0-beta.1)
  --channel <stable|beta>  Seleciona o canal de release (padrão: stable)
  --branch <nome>          Modo desenvolvimento: instala a partir de uma branch (ex.: develop)
  --source-dir <caminho>   Instala a partir de um diretório local já extraído
  --dry-run                Executa apenas o STEP 0 (Preflight) sem alterar o servidor
  --reset-admin-password   Gera nova senha aleatória para o usuário local 'opnserver'
  -h, --help               Exibe esta ajuda
EOF
}

parse_args() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --version)
                [[ $# -ge 2 ]] || { printf '[ERRO] --version exige um valor (ex.: v1.0.0).\n' >&2; exit 2; }
                OPT_VERSION="$2"
                shift 2
                ;;
            --channel)
                [[ $# -ge 2 ]] || { printf '[ERRO] --channel exige stable ou beta.\n' >&2; exit 2; }
                OPT_CHANNEL="$2"
                shift 2
                ;;
            --branch)
                [[ $# -ge 2 ]] || { printf '[ERRO] --branch exige o nome da branch (ex.: develop).\n' >&2; exit 2; }
                OPT_BRANCH="$2"
                shift 2
                ;;
            --source-dir)
                [[ $# -ge 2 ]] || { printf '[ERRO] --source-dir exige um diretório válido.\n' >&2; exit 2; }
                OPT_SOURCE_DIR="$2"
                shift 2
                ;;
            --remote)
                OPT_FORCE_REMOTE=1
                shift
                ;;
            --dry-run)
                OPT_DRY_RUN=1
                shift
                ;;
            --reset-admin-password)
                OPT_RESET_ADMIN_PASSWORD=1
                shift
                ;;
            -h|--help)
                usage
                exit 0
                ;;
            *)
                printf '[ERRO] Opção desconhecida: %s\n' "$1" >&2
                usage >&2
                exit 2
                ;;
        esac
    done

    if [[ "${OPT_CHANNEL}" != "stable" && "${OPT_CHANNEL}" != "beta" ]]; then
        printf '[ERRO] Canal inválido: %s (use stable ou beta).\n' "${OPT_CHANNEL}" >&2
        exit 2
    fi
}

cleanup() {
    if [[ -n "${WORK_DIR}" && -d "${WORK_DIR}" ]]; then
        rm -rf "${WORK_DIR}"
    fi
}

init_runtime() {
    mkdir -p /var/log /run
    WORK_DIR="$(mktemp -d /run/opnserver-install.XXXXXX)"
    chmod 0700 "${WORK_DIR}"
    DETAIL_LOG="${WORK_DIR}/detail.log"
    STATE_FILE="${WORK_DIR}/state.env"
    : > "${DETAIL_LOG}"
    : > "${STATE_FILE}"
    chmod 0600 "${DETAIL_LOG}" "${STATE_FILE}"
    trap cleanup EXIT
}

save_state() {
    local key="$1"
    local val="$2"
    printf '%s=%q\n' "${key}" "${val}" >> "${STATE_FILE}"
}

load_state() {
    if [[ -r "${STATE_FILE}" ]]; then
        # shellcheck disable=SC1090
        source "${STATE_FILE}"
    fi
}

log() {
    local msg="[OPNServer] $*"
    printf '%s\n' "${msg}"
}

warn() {
    local msg="[ATENCAO] $*"
    printf '%s\n' "${msg}" >&2
}

err() {
    local msg="[ERRO] $*"
    printf '%s\n' "${msg}" >&2
}

# Executa um STEP capturando saída ao vivo sem race condition (FIFO + wait)
# e propagando variáveis de estado e avisos corretamente para o processo pai.
run_step() {
    local step_num="$1"
    local step_title="$2"
    local step_fn="$3"
    local fail_fast="${4:-1}"

    STEP_NAME["${step_num}"]="${step_title}"
    echo ""
    printf '[OPNServer] ==========================================================\n' | tee -a "${DETAIL_LOG}"
    printf '[OPNServer] STEP %s: %s\n' "${step_num}" "${step_title}" | tee -a "${DETAIL_LOG}"
    printf '[OPNServer] ==========================================================\n' | tee -a "${DETAIL_LOG}"

    local step_tmp="${WORK_DIR}/step-${step_num}.log"
    local step_fifo="${WORK_DIR}/step-${step_num}.fifo"
    : > "${step_tmp}"
    rm -f "${step_fifo}"
    mkfifo "${step_fifo}"

    tee -a "${DETAIL_LOG}" "${step_tmp}" < "${step_fifo}" &
    local tee_pid=$!

    local step_rc=0
    ( set -Eeuo pipefail; "${step_fn}" ) > "${step_fifo}" 2>&1 || step_rc=$?

    wait "${tee_pid}" 2>/dev/null || true
    rm -f "${step_fifo}"
    load_state

    if [[ "${step_rc}" -eq 0 ]]; then
        if grep -q '^\[ATENCAO\]' "${step_tmp}" 2>/dev/null; then
            STEP_STATUS["${step_num}"]="ATENCAO"
            STEP_NOTES["${step_num}"]="Concluído com avisos — revise o log."
            HAS_WARNING=1
        else
            STEP_STATUS["${step_num}"]="OK"
            STEP_NOTES["${step_num}"]="Concluído com sucesso."
        fi
    else
        STEP_STATUS["${step_num}"]="ERRO"
        STEP_NOTES["${step_num}"]="FALHA NO STEP ${step_num} (código ${step_rc})"
        HAS_ERROR=1
        printf '[ERRO] Falha no STEP %s (%s).\n' "${step_num}" "${step_title}" | tee -a "${DETAIL_LOG}" >&2
        if [[ "${fail_fast}" -eq 1 ]]; then
            return 1
        fi
    fi

    rm -f "${step_tmp}"
    return 0
}

detect_primary_ip() {
    local ip=""
    if command -v ip >/dev/null 2>&1; then
        ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')"
        if [[ -z "${ip}" ]]; then
            local iface
            iface="$(ip -4 route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
            if [[ -n "${iface}" ]]; then
                ip="$(ip -4 -o addr show dev "${iface}" scope global 2>/dev/null | awk '{split($4,a,"/"); print a[1]; exit}')"
            fi
        fi
    fi
    if [[ -z "${ip}" ]]; then
        ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    fi
    [[ -n "${ip}" ]] || ip="127.0.0.1"
    printf '%s\n' "${ip}"
}

wait_for_socket() {
    local sock_path="$1"
    local timeout_sec="${2:-15}"
    local elapsed=0
    while [[ "${elapsed}" -lt "${timeout_sec}" ]]; do
        if [[ -S "${sock_path}" ]]; then
            return 0
        fi
        sleep 1
        elapsed=$((elapsed + 1))
    done
    return 1
}

wait_for_healthcheck() {
    local url="$1"
    local timeout_sec="${2:-20}"
    local insecure="${3:-0}"
    local elapsed=0
    local body=""
    local curl_opts=(-fsS --max-time 3)
    [[ "${insecure}" -eq 1 ]] && curl_opts+=(-k)

    while [[ "${elapsed}" -lt "${timeout_sec}" ]]; do
        if body="$(curl "${curl_opts[@]}" "${url}" 2>/dev/null)"; then
            if printf '%s' "${body}" | grep -q '"authd"[[:space:]]*:[[:space:]]*"connected"'; then
                printf '%s\n' "${body}"
                return 0
            fi
        fi
        sleep 1
        elapsed=$((elapsed + 1))
    done
    return 1
}

generate_initial_password() {
    if command -v python3 >/dev/null 2>&1; then
        python3 - <<'PY'
import secrets

upper = "ABCDEFGHJKMNPQRSTUVWXYZ"
lower = "abcdefghjkmnpqrstuvwxyz"
digits = "23456789"
pool = upper + lower + digits

chars = [
    secrets.choice(upper),
    secrets.choice(lower),
    secrets.choice(digits),
]
chars.extend(secrets.choice(pool) for _ in range(7))
secrets.SystemRandom().shuffle(chars)
print("".join(chars))
PY
    else
        local p_up p_lo p_dg p_rest
        p_up="$(tr -dc 'ABCDEFGHJKMNPQRSTUVWXYZ' </dev/urandom | head -c 1)"
        p_lo="$(tr -dc 'abcdefghjkmnpqrstuvwxyz' </dev/urandom | head -c 1)"
        p_dg="$(tr -dc '23456789' </dev/urandom | head -c 1)"
        p_rest="$(tr -dc 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789' </dev/urandom | head -c 7)"
        printf '%s%s%s%s\n' "${p_up}" "${p_lo}" "${p_dg}" "${p_rest}"
    fi
}

# ===========================================================================
# STEP 0: Preflight (Somente Leitura) + Trava, Recursos, Portas e Timezone
# ===========================================================================
step_0_preflight() {
    # 1. Sistema operacional e versão
    if [[ -r /etc/os-release ]]; then
        # shellcheck disable=SC1091
        . /etc/os-release
        log "Sistema detectado: ${PRETTY_NAME:-desconhecido}"
        if [[ "${ID:-}" != "ubuntu" ]]; then
            warn "Distribuição '${ID:-desconhecida}' não é oficialmente homologada. Alvo oficial: Ubuntu Server 26.04 LTS."
        elif [[ "${VERSION_ID:-}" != "26.04" ]]; then
            warn "Versão Ubuntu detectada (${VERSION_ID:-desconhecida}) difere do alvo homologado (26.04 LTS)."
        fi
    else
        warn "Arquivo /etc/os-release não encontrado."
    fi

    # 2. Arquitetura
    local arch
    arch="$(uname -m)"
    case "${arch}" in
        x86_64|aarch64)
            log "Arquitetura suportada: ${arch}"
            ;;
        *)
            err "Arquitetura não suportada: ${arch} (suportadas: x86_64, aarch64)."
            return 1
            ;;
    esac

    # 3. Aguarda cloud-init finalizar em VMs recém-provisionadas
    if command -v cloud-init >/dev/null 2>&1; then
        local ci_status
        ci_status="$(cloud-init status 2>/dev/null || true)"
        if printf '%s' "${ci_status}" | grep -q 'running'; then
            log "Aguardando cloud-init finalizar (timeout 120s)..."
            timeout 120 cloud-init status --wait >/dev/null 2>&1 || warn "cloud-init ainda em andamento após 120s."
        fi
    fi

    # 4. Espaço em disco (>= 2048 MB em / e /var)
    local root_avail_mb var_avail_mb
    root_avail_mb="$(df -Pm / | awk 'NR==2 {print $4}')"
    var_avail_mb="$(df -Pm /var | awk 'NR==2 {print $4}')"
    log "Espaço livre: / = ${root_avail_mb} MB | /var = ${var_avail_mb} MB"
    if [[ "${root_avail_mb}" -lt 2048 ]]; then
        err "Espaço livre insuficiente em / (${root_avail_mb} MB; mínimo exigido: 2048 MB)."
        return 1
    fi
    if [[ "${var_avail_mb}" -lt 2048 ]]; then
        err "Espaço livre insuficiente em /var (${var_avail_mb} MB; mínimo exigido: 2048 MB)."
        return 1
    fi

    # 5. Memória RAM (>= 1024 MB)
    local mem_total_mb
    mem_total_mb="$(awk '/MemTotal:/ {printf "%d", $2/1024}' /proc/meminfo)"
    log "Memória RAM detectada: ${mem_total_mb} MB"
    if [[ "${mem_total_mb}" -lt 900 ]]; then
        err "Memória RAM insuficiente (${mem_total_mb} MB; mínimo recomendado: 1024 MB)."
        return 1
    fi

    # 6. Detecção de instalação prévia (idempotência)
    if [[ -f "${ENV_FILE}" || -f "${DB_FILE}" || -L "${CURRENT_LINK}" ]]; then
        save_state IS_EXISTING_INSTALL 1
        log "Instalação anterior do OPNServer detectada — modo idempotente ativado (banco, backend.env, SSL e senha preservados)."
    else
        save_state IS_EXISTING_INSTALL 0
        log "Servidor limpo detectado — prosseguindo com instalação inicial."
    fi

    # 7. Verificação de conflito de portas 8000 e 8001
    if command -v ss >/dev/null 2>&1; then
        local p8000 p8001
        p8000="$(ss -lntp 2>/dev/null | grep -E "[:.]${LISTEN_PORT}[[:space:]]" || true)"
        if [[ -n "${p8000}" ]] && ! printf '%s' "${p8000}" | grep -qE 'uvicorn|python'; then
            err "Porta ${LISTEN_PORT}/tcp já está em uso por outro processo: ${p8000}"
            return 1
        fi
        p8001="$(ss -lntp 2>/dev/null | grep -E "[:.]${HTTPS_PORT}[[:space:]]" || true)"
        if [[ -n "${p8001}" ]] && ! printf '%s' "${p8001}" | grep -q 'nginx'; then
            err "Porta ${HTTPS_PORT}/tcp já está em uso por outro processo: ${p8001}"
            return 1
        fi
        log "Portas ${LISTEN_PORT}/tcp e ${HTTPS_PORT}/tcp validadas."
    fi

    # 8. Conectividade básica (quando não estiver em modo local com wheels)
    if [[ -z "${OPT_SOURCE_DIR}" ]] && command -v curl >/dev/null 2>&1; then
        if ! curl -fsSI --max-time 10 "https://github.com" >/dev/null 2>&1 \
            && ! curl -fsSI --max-time 10 "https://opnserver.com.br" >/dev/null 2>&1; then
            err "Sem conectividade HTTPS externa para baixar a release ou pacotes APT."
            return 1
        fi
        log "Conectividade HTTPS verificada."
    fi

    # 9. Timezone e NTP (somente leitura em dry-run)
    if [[ "${OPT_DRY_RUN}" -eq 0 ]]; then
        local target_tz="${OPNSERVER_TIMEZONE:-America/Sao_Paulo}"
        local current_tz=""
        if command -v timedatectl >/dev/null 2>&1; then
            current_tz="$(timedatectl show -p Timezone --value 2>/dev/null || true)"
        elif [[ -r /etc/timezone ]]; then
            current_tz="$(tr -d '[:space:]' < /etc/timezone 2>/dev/null || true)"
        fi
        if [[ "${current_tz}" != "${target_tz}" ]]; then
            if command -v timedatectl >/dev/null 2>&1 && timedatectl set-timezone "${target_tz}" 2>/dev/null; then
                log "Timezone atualizado para ${target_tz}."
            elif [[ -f "/usr/share/zoneinfo/${target_tz}" ]]; then
                ln -sfn "/usr/share/zoneinfo/${target_tz}" /etc/localtime
                printf '%s\n' "${target_tz}" > /etc/timezone
                log "Timezone atualizado para ${target_tz}."
            else
                warn "Não foi possível ajustar o timezone para ${target_tz}."
            fi
        else
            log "Timezone já configurado: ${current_tz}."
        fi

        if command -v timedatectl >/dev/null 2>&1; then
            timedatectl set-ntp true 2>/dev/null || true
            local ntp_synced
            ntp_synced="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo 'no')"
            if [[ "${ntp_synced}" != "yes" ]]; then
                systemctl restart systemd-timesyncd 2>/dev/null || true
                sleep 2
                ntp_synced="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo 'no')"
            fi
            if [[ "${ntp_synced}" == "yes" ]]; then
                log "Sincronização NTP confirmada: $(date '+%Y-%m-%d %H:%M:%S %Z')."
            else
                warn "NTP ainda não sincronizado (verifique porta UDP 123 se necessário)."
            fi
        fi
    fi

    local ip
    ip="$(detect_primary_ip)"
    save_state SERVER_IP "${ip}"
    log "IP principal detectado: ${ip}"
}

# ===========================================================================
# STEP 1: Instalação de Dependências APT Base (sem git em produção)
# ===========================================================================
step_1_install_dependencies() {
    local apt_opts=(
        -o DPkg::Lock::Timeout=300
        -o Acquire::Retries=3
        -o Acquire::http::Timeout=30
        -o Acquire::https::Timeout=30
    )

    local required_pkgs=(
        curl
        ca-certificates
        nginx
        openssl
        python3
        python3-venv
        python3-yaml
        sqlite3
        libsqlite3-0
        acl
        bash-completion
        iputils-ping
        iputils-arping
        tar
        gzip
    )

    # Em modo desenvolvimento (--branch), python3-pip pode ser necessário caso não haja wheelhouse
    if [[ -n "${OPT_BRANCH}" ]]; then
        required_pkgs+=(python3-pip)
    fi

    local missing_pkgs=()
    local pkg
    for pkg in "${required_pkgs[@]}"; do
        if ! dpkg -s "${pkg}" >/dev/null 2>&1; then
            missing_pkgs+=("${pkg}")
        fi
    done

    if [[ "${#missing_pkgs[@]}" -gt 0 ]]; then
        log "Atualizando índices APT (com espera automática de lock até 300s)..."
        apt-get "${apt_opts[@]}" update -qq
        save_state APT_UPDATED 1
        log "Instalando dependências base: ${missing_pkgs[*]}..."
        apt-get "${apt_opts[@]}" install -y --no-install-recommends "${missing_pkgs[@]}"
    else
        log "Todas as dependências APT base já estão instaladas."
    fi

    local cmd_req
    for cmd_req in curl nginx openssl python3 sqlite3 setfacl tar; do
        command -v "${cmd_req}" >/dev/null 2>&1 || {
            err "Dependência obrigatória '${cmd_req}' não encontrada após instalação."
            return 1
        }
    done

    log "Nginx   : $(nginx -v 2>&1)"
    log "Python  : $(python3 --version)"
    log "SQLite  : $(sqlite3 --version)"
    log "OpenSSL : $(openssl version)"
}

# ===========================================================================
# STEP 2: Identidades, Grupos e Estrutura de Diretórios (antes do systemd)
# ===========================================================================
step_2_prepare_identities_and_dirs() {
    if ! getent group "${DB_GROUP}" >/dev/null 2>&1; then
        log "Criando grupo de sistema '${DB_GROUP}'..."
        groupadd --system "${DB_GROUP}"
    fi

    if ! id -u "${DB_USER}" >/dev/null 2>&1; then
        log "Criando usuário de sistema '${DB_USER}'..."
        useradd --system \
            --gid "${DB_GROUP}" \
            --home-dir "${DB_DIR}" \
            --shell /usr/sbin/nologin \
            --comment "OPNServer SQLite Owner" \
            "${DB_USER}"
    fi

    if ! id -u "${API_USER}" >/dev/null 2>&1; then
        log "Criando usuário de sistema '${API_USER}' (privilégio mínimo)..."
        useradd --system \
            --gid "${DB_GROUP}" \
            --home-dir "${CURRENT_LINK}/backend" \
            --shell /usr/sbin/nologin \
            --comment "OPNServer FastAPI Service" \
            "${API_USER}"
    else
        usermod -aG "${DB_GROUP}" "${API_USER}"
    fi

    install -d -o "${DB_USER}" -g "${DB_GROUP}" -m 0770 "${DB_DIR}"
    install -d -o root -g "${DB_GROUP}" -m 0755 "/opt/opnserver" "${RELEASES_ROOT}"
    install -d -o root -g root -m 0755 "${BACKUP_ROOT}"

    if ! getent group "${LOCAL_ADMIN_GROUP}" >/dev/null 2>&1; then
        log "Criando grupo restrito '${LOCAL_ADMIN_GROUP}'..."
        groupadd "${LOCAL_ADMIN_GROUP}"
    fi

    local user_existed=0
    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1; then
        user_existed=1
        log "Usuário local '${LOCAL_ADMIN_USER}' já existe; garantindo vínculo ao grupo '${LOCAL_ADMIN_GROUP}'."
        usermod -g "${LOCAL_ADMIN_GROUP}" "${LOCAL_ADMIN_USER}"
    else
        log "Criando usuário administrador local '${LOCAL_ADMIN_USER}'..."
        useradd -m -g "${LOCAL_ADMIN_GROUP}" -s /bin/bash -c "OPNServer Local Administrator" "${LOCAL_ADMIN_USER}"
    fi

    if [[ "${IS_EXISTING_INSTALL}" -eq 0 || "${user_existed}" -eq 0 || "${OPT_RESET_ADMIN_PASSWORD}" -eq 1 ]]; then
        local new_pass
        new_pass="$(generate_initial_password)"
        printf '%s:%s\n' "${LOCAL_ADMIN_USER}" "${new_pass}" | chpasswd
        save_state LOCAL_ADMIN_PASS "${new_pass}"
        save_state ADMIN_PASSWORD_CHANGED 1
        if [[ "${OPT_RESET_ADMIN_PASSWORD}" -eq 1 ]]; then
            log "Senha do usuário '${LOCAL_ADMIN_USER}' redefinida conforme solicitado (--reset-admin-password)."
        else
            log "Senha temporária inicial gerada em memória para primeiro acesso do usuário '${LOCAL_ADMIN_USER}'."
        fi
    else
        save_state ADMIN_PASSWORD_CHANGED 0
        log "Instalação anterior detectada: senha atual do usuário '${LOCAL_ADMIN_USER}' preservada (use --reset-admin-password para redefinir)."
    fi

    if id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "sudo"; then
        gpasswd -d "${LOCAL_ADMIN_USER}" sudo >/dev/null 2>&1 || true
        log "Usuário '${LOCAL_ADMIN_USER}' removido do grupo 'sudo' (acesso restrito)."
    fi

    local admin_home="/home/${LOCAL_ADMIN_USER}"
    install -d -o "${LOCAL_ADMIN_USER}" -g "${DB_GROUP}" -m 0750 "${admin_home}"
    local folder_name
    for folder_name in "Área de Trabalho" "Documentos" "Downloads" "Imagens" "Vídeos"; do
        local target_dir="${admin_home}/${folder_name}"
        if [[ ! -d "${target_dir}" ]]; then
            install -d -o "${LOCAL_ADMIN_USER}" -g "${DB_GROUP}" -m 2775 "${target_dir}"
        else
            chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "${target_dir}"
            chmod 2775 "${target_dir}"
        fi
    done

    install -d -o root -g "${LOCAL_ADMIN_GROUP}" -m 2770 "/srv/shares"
    setfacl -m "g:${LOCAL_ADMIN_GROUP}:rwx,d:g:${LOCAL_ADMIN_GROUP}:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/srv/shares"
    if [[ -d "/var/lib/samba/sysvol" ]]; then
        setfacl -m "g:${LOCAL_ADMIN_GROUP}:rx,u:${API_USER}:rx" "/var/lib/samba" || true
        setfacl -R -m "g:${LOCAL_ADMIN_GROUP}:rwx,d:g:${LOCAL_ADMIN_GROUP}:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/var/lib/samba/sysvol" || true
    fi

    log "Identidades, pastas nativas e ACLs de /srv/shares configuradas com sucesso."
}

# ===========================================================================
# Resolução do Pacote da Release (Local, Manifesto/GitHub Release ou Branch Dev)
# ===========================================================================
download_with_retry() {
    local url="$1"
    local dest="$2"
    curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 300 -o "${dest}" "${url}"
}

resolve_and_fetch_payload() {
    local extract_dir="${WORK_DIR}/payload"
    mkdir -p "${extract_dir}"

    # Caso 1: Diretório local explícito (--source-dir) ou execução de dentro de um pacote já extraído
    if [[ -n "${OPT_SOURCE_DIR}" ]]; then
        [[ -d "${OPT_SOURCE_DIR}" ]] || { err "Diretório --source-dir não encontrado: ${OPT_SOURCE_DIR}"; return 1; }
        RESOLVED_SOURCE_DIR="$(cd "${OPT_SOURCE_DIR}" && pwd)"
        if [[ -f "${RESOLVED_SOURCE_DIR}/VERSION" ]]; then
            RELEASE_VERSION="$(tr -d '[:space:]' < "${RESOLVED_SOURCE_DIR}/VERSION")"
        else
            RELEASE_VERSION="local-${TIMESTAMP}"
        fi
        log "Usando código local em ${RESOLVED_SOURCE_DIR} (versão: ${RELEASE_VERSION})."
        return 0
    fi

    local script_path="${BASH_SOURCE[0]:-}"
    if [[ "${OPT_FORCE_REMOTE}" -eq 0 && -z "${OPT_VERSION}" && -z "${OPT_BRANCH}" && -n "${script_path}" && -f "${script_path}" ]]; then
        local parent_dir
        parent_dir="$(cd "$(dirname "${script_path}")/.." && pwd)"
        if [[ "${parent_dir}" != "${RELEASES_ROOT}"/* && "${parent_dir}" != "${CURRENT_LINK}" ]] \
            && [[ -f "${parent_dir}/VERSION" && -f "${parent_dir}/app/index.html" && -d "${parent_dir}/backend" ]]; then
            RESOLVED_SOURCE_DIR="${parent_dir}"
            RELEASE_VERSION="$(tr -d '[:space:]' < "${parent_dir}/VERSION")"
            log "Pacote da release detectado localmente em ${RESOLVED_SOURCE_DIR} (versão: ${RELEASE_VERSION})."
            return 0
        fi
    fi

    # Caso 2: Modo desenvolvimento (--branch develop) — baixa tarball da branch sem exigir git
    if [[ -n "${OPT_BRANCH}" ]]; then
        warn "MODO DESENVOLVIMENTO: baixando branch '${OPT_BRANCH}' (não recomendado para produção)."
        local branch_tar="${WORK_DIR}/branch-${OPT_BRANCH}.tar.gz"
        local branch_url="${GITHUB_WEB_BASE}/archive/refs/heads/${OPT_BRANCH}.tar.gz"
        log "Baixando tarball da branch ${OPT_BRANCH} (${branch_url})..."
        download_with_retry "${branch_url}" "${branch_tar}"
        tar -xzf "${branch_tar}" -C "${extract_dir}" --strip-components=1
        RESOLVED_SOURCE_DIR="${extract_dir}"
        RELEASE_VERSION="dev-${OPT_BRANCH}-${TIMESTAMP}"
        return 0
    fi

    # Caso 3: Release oficial versionada (manifesto opnserver.com.br ou GitHub Releases)
    local artifact_url=""
    local expected_sha=""
    local resolved_ver="${OPT_VERSION}"

    if [[ -z "${resolved_ver}" ]]; then
        local manifest_url="${DEFAULT_MANIFEST_BASE}/${OPT_CHANNEL}.json"
        local manifest_file="${WORK_DIR}/manifest.json"
        log "Consultando manifesto do canal '${OPT_CHANNEL}' (${manifest_url})..."
        if download_with_retry "${manifest_url}" "${manifest_file}" 2>/dev/null; then
            read -r resolved_ver artifact_url expected_sha < <(
                python3 - "${manifest_file}" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
print(data.get("version", ""), data.get("url", ""), data.get("sha256", ""))
PY
            )
        fi
    fi

    # Fallback para GitHub Releases API caso o manifesto ainda não esteja publicado
    if [[ -z "${resolved_ver}" ]]; then
        log "Manifesto remoto indisponível; consultando GitHub Releases (${OPT_CHANNEL})..."
        local gh_json="${WORK_DIR}/gh-releases.json"
        if [[ "${OPT_CHANNEL}" == "stable" ]]; then
            download_with_retry "${GITHUB_API_BASE}/releases/latest" "${gh_json}" || {
                err "Nenhuma release estável encontrada no GitHub. Para testes antes da v1.0.0, use --channel beta ou dev.sh (--branch develop)."
                return 1
            }
            resolved_ver="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("tag_name",""))' "${gh_json}")"
        else
            download_with_retry "${GITHUB_API_BASE}/releases" "${gh_json}" || {
                err "Não foi possível consultar releases no GitHub."
                return 1
            }
            resolved_ver="$(python3 -c 'import json,sys; rs=json.load(open(sys.argv[1])); print(rs[0].get("tag_name","") if rs else "")' "${gh_json}")"
        fi
    fi

    [[ -n "${resolved_ver}" ]] || { err "Não foi possível determinar a versão da release."; return 1; }
    RELEASE_VERSION="${resolved_ver}"

    local tarball_name="opnserver-${RELEASE_VERSION}.tar.gz"
    if [[ -z "${artifact_url}" ]]; then
        artifact_url="${GITHUB_WEB_BASE}/releases/download/${RELEASE_VERSION}/${tarball_name}"
    fi

    local tarball_path="${WORK_DIR}/${tarball_name}"
    local sums_path="${WORK_DIR}/SHA256SUMS"
    log "Baixando release ${RELEASE_VERSION} (${artifact_url})..."
    download_with_retry "${artifact_url}" "${tarball_path}"

    # Verificação de integridade SHA-256
    if [[ -n "${expected_sha}" ]]; then
        local actual_sha
        actual_sha="$(sha256sum "${tarball_path}" | awk '{print $1}')"
        if [[ "${actual_sha}" != "${expected_sha}" ]]; then
            err "Falha de integridade SHA-256! Esperado: ${expected_sha} | Obtido: ${actual_sha}"
            return 1
        fi
        log "Integridade SHA-256 verificada com sucesso (manifesto)."
    else
        local sums_url="${artifact_url%/*}/SHA256SUMS"
        log "Baixando e validando SHA256SUMS (${sums_url})..."
        download_with_retry "${sums_url}" "${sums_path}" || {
            err "Arquivo SHA256SUMS obrigatório ausente para a release ${RELEASE_VERSION}."
            return 1
        }
        (cd "${WORK_DIR}" && grep " ${tarball_name}\$" "${sums_path}" | sha256sum -c -) || {
            err "Falha na verificação SHA256SUMS do artefato ${tarball_name}."
            return 1
        }
        log "Integridade SHA-256 verificada com sucesso (SHA256SUMS)."
    fi

    tar -xzf "${tarball_path}" -C "${extract_dir}"
    # Suporta tarball com ou sem diretório raiz único
    if [[ ! -f "${extract_dir}/app/index.html" ]]; then
        local nested
        nested="$(find "${extract_dir}" -mindepth 1 -maxdepth 1 -type d | head -n1)"
        if [[ -n "${nested}" && -f "${nested}/app/index.html" ]]; then
            RESOLVED_SOURCE_DIR="${nested}"
        else
            err "Estrutura da release inválida: app/index.html não encontrado."
            return 1
        fi
    else
        RESOLVED_SOURCE_DIR="${extract_dir}"
    fi
}

# ===========================================================================
# STEP 3: Staging Atômico da Release e Virtualenv Offline (wheelhouse)
# ===========================================================================
step_3_stage_release_and_venv() {
    resolve_and_fetch_payload

    [[ -f "${RESOLVED_SOURCE_DIR}/app/index.html" ]] || { err "Build do frontend ausente em app/index.html."; return 1; }
    [[ -d "${RESOLVED_SOURCE_DIR}/backend/app" ]] || { err "Código do backend ausente em backend/app."; return 1; }
    [[ -f "${RESOLVED_SOURCE_DIR}/backend/requirements.txt" ]] || { err "backend/requirements.txt ausente."; return 1; }
    [[ -f "${RESOLVED_SOURCE_DIR}/database/migrations/001_initial_schema.sql" ]] || { err "Migração SQLite inicial ausente."; return 1; }

    local target_release_dir="${RELEASES_ROOT}/${RELEASE_VERSION}"
    if [[ -d "${target_release_dir}" ]]; then
        target_release_dir="${RELEASES_ROOT}/${RELEASE_VERSION}-${TIMESTAMP}"
    fi

    log "Preparando staging atômico em ${target_release_dir}..."
    mkdir -p "${target_release_dir}"

    local subdir
    for subdir in app backend database scripts system; do
        if [[ -d "${RESOLVED_SOURCE_DIR}/${subdir}" ]]; then
            cp -a "${RESOLVED_SOURCE_DIR}/${subdir}" "${target_release_dir}/${subdir}"
        fi
    done
    if [[ -d "${RESOLVED_SOURCE_DIR}/wheels" ]]; then
        cp -a "${RESOLVED_SOURCE_DIR}/wheels" "${target_release_dir}/wheels"
    fi
    printf '%s\n' "${RELEASE_VERSION}" > "${target_release_dir}/VERSION"

    local backend_dir="${target_release_dir}/backend"
    log "Criando virtualenv Python em ${backend_dir}/.venv..."
    python3 -m venv "${backend_dir}/.venv"

    if [[ -d "${target_release_dir}/wheels" ]] && [[ -n "$(find "${target_release_dir}/wheels" -maxdepth 1 -name '*.whl' -print -quit 2>/dev/null)" ]]; then
        log "Instalando dependências Python OFFLINE a partir do wheelhouse empacotado..."
        "${backend_dir}/.venv/bin/pip" install \
            --no-index \
            --find-links="${target_release_dir}/wheels" \
            -r "${backend_dir}/requirements.txt" \
            --quiet
    else
        warn "Wheelhouse offline ausente (modo desenvolvimento); instalando dependências via PyPI com retry..."
        "${backend_dir}/.venv/bin/pip" install \
            --no-cache-dir \
            --retries 5 \
            --timeout 30 \
            -r "${backend_dir}/requirements.txt" \
            --quiet
    fi

    # Pré-validação de sintaxe do backend e do daemon privilegiado opnauthd
    log "Validando sintaxe do backend e registro de handlers do opnserver-authd..."
    "${backend_dir}/.venv/bin/python" -m compileall -q "${backend_dir}/app"
    if [[ -f "${target_release_dir}/system/authd/opnserver-authd.py" && -d "${target_release_dir}/system/authd/opnauthd" ]]; then
        python3 -m compileall -q "${target_release_dir}/system/authd/opnauthd" "${target_release_dir}/system/authd/opnserver-authd.py"
        PYTHONPATH="${target_release_dir}/system/authd" python3 -c "from opnauthd.handlers import register_all_handlers; register_all_handlers()"
    fi

    chown -R root:"${DB_GROUP}" "${target_release_dir}"
    chmod -R o-rwx "${target_release_dir}"
    chmod 0755 "${target_release_dir}" "${target_release_dir}/scripts" 2>/dev/null || true
    chmod 0750 "${target_release_dir}/scripts/"*.sh 2>/dev/null || true

    # Preserva /etc/opnserver/backend.env se já existir (idempotência)
    install -d -o root -g "${DB_GROUP}" -m 0750 "${ENV_DIR}"
    if [[ ! -f "${ENV_FILE}" ]]; then
        local session_secret
        session_secret="$(openssl rand -hex 32)"
        cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=${LISTEN_HOST}
OPNSERVER_PORT=${LISTEN_PORT}
OPNSERVER_SESSION_SECRET=${session_secret}
EOF
        chown root:"${DB_GROUP}" "${ENV_FILE}"
        chmod 0640 "${ENV_FILE}"
        log "Arquivo ${ENV_FILE} criado com novo OPNSERVER_SESSION_SECRET."
    else
        if ! grep -q '^OPNSERVER_SESSION_SECRET=.\+' "${ENV_FILE}"; then
            printf 'OPNSERVER_SESSION_SECRET=%s\n' "$(openssl rand -hex 32)" >> "${ENV_FILE}"
        fi
        chown root:"${DB_GROUP}" "${ENV_FILE}"
        chmod 0640 "${ENV_FILE}"
        log "Arquivo ${ENV_FILE} existente preservado."
    fi

    save_state RELEASE_VERSION "${RELEASE_VERSION}"
    save_state RELEASE_DIR "${target_release_dir}"
    log "Staging concluído com sucesso em ${target_release_dir}."
}

# ===========================================================================
# STEP 4: Banco de Dados SQLite (Migrações Transacionais com -bail)
# ===========================================================================
step_4_prepare_database() {
    local migrations_dir="${RELEASE_DIR}/database/migrations"
    [[ -d "${migrations_dir}" ]] || { err "Diretório de migrações não encontrado em ${migrations_dir}."; return 1; }

    local has_migrations_table
    has_migrations_table="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations';" 2>/dev/null || echo 0)"

    local applied_count=0
    local mig_file
    while IFS= read -r mig_file; do
        local mig_name
        mig_name="$(basename "${mig_file}" .sql)"

        local already_applied="0"
        if [[ "${has_migrations_table}" == "1" ]]; then
            already_applied="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM schema_migrations WHERE version='${mig_name}';" 2>/dev/null || echo 0)"
        fi

        if [[ "${already_applied}" == "0" ]]; then
            log "Aplicando migração SQLite (transacional): ${mig_name}..."
            local tx_sql="${WORK_DIR}/mig-${mig_name}.sql"
            {
                echo "PRAGMA foreign_keys = ON;"
                echo "BEGIN IMMEDIATE;"
                cat "${mig_file}"
                echo ""
                echo "INSERT OR IGNORE INTO schema_migrations (version) VALUES ('${mig_name}');"
                echo "COMMIT;"
            } > "${tx_sql}"
            sqlite3 -bail "${DB_FILE}" < "${tx_sql}"
            rm -f "${tx_sql}"
            has_migrations_table="1"
            applied_count=$((applied_count + 1))
        else
            log "Migração já aplicada (ignorada): ${mig_name}"
        fi
    done < <(find "${migrations_dir}" -maxdepth 1 -type f -name '*.sql' | sort)

    sqlite3 -bail "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null
    local integrity
    integrity="$(sqlite3 "${DB_FILE}" "PRAGMA integrity_check;" 2>/dev/null || echo 'failed')"
    [[ "${integrity}" == "ok" ]] || { err "Falha no PRAGMA integrity_check do SQLite: ${integrity}"; return 1; }

    chown "${DB_USER}:${DB_GROUP}" "${DB_DIR}"/opnserver.db*
    chmod 0660 "${DB_DIR}"/opnserver.db*

    local tables
    tables="$(sqlite3 "${DB_FILE}" '.tables')"
    [[ -n "${tables}" ]] || { err "Nenhuma tabela encontrada em ${DB_FILE}."; return 1; }
    log "Banco SQLite validado em ${DB_FILE} (${applied_count} migração(ões) aplicada(s), integrity_check=ok)."
}

# ===========================================================================
# STEP 5: Webserver Nginx (HTTPS :8001), TLS, Rotação de Logs e Firewall
# ===========================================================================
step_5_configure_webserver_and_network() {
    mkdir -p "${WEB_ROOT}" "${BACKUP_ROOT}" "${SSL_DIR}"
    chmod 700 "${SSL_DIR}"

    local ip="${SERVER_IP:-$(detect_primary_ip)}"
    save_state SERVER_IP "${ip}"

    if [[ ! -f "${SSL_CERT}" || ! -f "${SSL_KEY}" ]]; then
        log "Gerando certificado SSL autoassinado RSA 3072 para IP ${ip}..."
        openssl req -x509 -nodes -days 825 \
            -newkey rsa:3072 \
            -keyout "${SSL_KEY}" \
            -out "${SSL_CERT}" \
            -subj "/CN=OPNServer" \
            -addext "subjectAltName=IP:${ip},DNS:localhost"
        chmod 600 "${SSL_KEY}"
        chmod 644 "${SSL_CERT}"
    else
        log "Certificado SSL existente preservado em ${SSL_DIR}."
    fi

    if [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        local html_bkp="${BACKUP_ROOT}/html-bkp-${TIMESTAMP}"
        log "Backup do conteúdo anterior de ${WEB_ROOT} em ${html_bkp}..."
        mkdir -p "${html_bkp}"
        find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec mv -t "${html_bkp}" -- {} +
    fi

    log "Publicando frontend da release ${RELEASE_VERSION} em ${WEB_ROOT}..."
    cp -a "${RELEASE_DIR}/app/." "${WEB_ROOT}/"
    if getent group www-data >/dev/null 2>&1; then
        chown -R root:www-data "${WEB_ROOT}"
    else
        chown -R root:root "${WEB_ROOT}"
    fi
    find "${WEB_ROOT}" -type d -exec chmod 755 {} +
    find "${WEB_ROOT}" -type f -exec chmod 644 {} +

    log "Configurando VirtualHost Nginx em ${NGINX_SITE} (HTTPS :${HTTPS_PORT})..."
    cat > "${NGINX_SITE}" <<EOF
server {
    listen ${HTTPS_PORT} ssl;
    listen [::]:${HTTPS_PORT} ssl;

    server_name _;

    root ${WEB_ROOT};
    index index.html;

    ssl_certificate ${SSL_CERT};
    ssl_certificate_key ${SSL_KEY};

    ssl_protocols TLSv1.2 TLSv1.3;

    access_log /var/log/nginx/opnserver-access.log;
    error_log /var/log/nginx/opnserver-error.log;

    location /api/ {
        client_max_body_size 64m;
        proxy_pass http://${LISTEN_HOST}:${LISTEN_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 15s;
        proxy_send_timeout 120s;
        proxy_read_timeout 3600s;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }

    location ~ /\. {
        deny all;
    }
}
EOF

    rm -f /etc/nginx/sites-enabled/default
    ln -sfn "${NGINX_SITE}" "${NGINX_LINK}"

    nginx -t
    systemctl enable nginx >/dev/null 2>&1
    systemctl restart nginx
    systemctl is-active --quiet nginx || { err "Nginx não iniciou corretamente."; return 1; }

    # Rotação de logs Nginx + teto do journald
    cat > "/etc/logrotate.d/opnserver" <<'EOF'
/var/log/nginx/opnserver-access.log
/var/log/nginx/opnserver-error.log {
    daily
    rotate 14
    maxsize 50M
    missingok
    notifempty
    compress
    delaycompress
    sharedscripts
    postrotate
        [ -s /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)" 2>/dev/null || true
    endscript
}
EOF
    chmod 0644 "/etc/logrotate.d/opnserver"

    install -d -o root -g root -m 0755 "/etc/systemd/journald.conf.d"
    cat > "/etc/systemd/journald.conf.d/opnserver.conf" <<'EOF'
[Journal]
SystemMaxUse=500M
MaxRetentionSec=30day
EOF
    chmod 0644 "/etc/systemd/journald.conf.d/opnserver.conf"
    systemctl restart systemd-journald || true

    # Perfil de aplicação UFW (útil mesmo se o admin habilitar UFW depois)
    if [[ -d /etc/ufw/applications.d ]]; then
        cat > "/etc/ufw/applications.d/opnserver" <<EOF
[OPNServer]
title=OPNServer Web Panel (HTTPS)
description=Painel administrativo HTTPS do OPNServer
ports=${HTTPS_PORT}/tcp
EOF
        chmod 0644 "/etc/ufw/applications.d/opnserver"
    fi

    if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
        log "UFW ativo. Aplicando regras mínimas de menor privilégio..."
        ufw allow "${HTTPS_PORT}/tcp" comment "OPNServer HTTPS Web Panel" >/dev/null
        ufw allow in on lo to any port "${LISTEN_PORT}" proto tcp comment "OPNServer Internal API" >/dev/null

        local primary_iface="" iface_cidr="" lan_cidr=""
        primary_iface="$(ip -4 route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
        if [[ -n "${primary_iface}" ]]; then
            iface_cidr="$(ip -4 -o addr show dev "${primary_iface}" scope global 2>/dev/null | awk '{print $4; exit}')"
        fi
        if [[ -n "${iface_cidr}" ]]; then
            lan_cidr="$(python3 -c "import ipaddress, sys; print(ipaddress.ip_interface(sys.argv[1]).network)" "${iface_cidr}" 2>/dev/null || true)"
        fi

        local allowed_nets=()
        if [[ -n "${lan_cidr}" ]]; then
            allowed_nets=("${lan_cidr}")
        else
            allowed_nets=("10.0.0.0/8" "172.16.0.0/12" "192.168.0.0/16")
        fi

        local ad_ports=(
            "53/tcp:OPNServer Samba DNS TCP"
            "53/udp:OPNServer Samba DNS UDP"
            "88/tcp:OPNServer Kerberos TCP"
            "88/udp:OPNServer Kerberos UDP"
            "123/udp:OPNServer NTP/W32Time"
            "135/tcp:OPNServer RPC Endpoint Mapper"
            "137/udp:OPNServer NetBIOS Name"
            "138/udp:OPNServer NetBIOS Datagram"
            "139/tcp:OPNServer NetBIOS Session"
            "389/tcp:OPNServer LDAP TCP"
            "389/udp:OPNServer CLDAP UDP"
            "445/tcp:OPNServer SMB/CIFS"
            "464/tcp:OPNServer Kerberos kpasswd TCP"
            "464/udp:OPNServer Kerberos kpasswd UDP"
            "636/tcp:OPNServer LDAPS"
            "3268/tcp:OPNServer Global Catalog"
            "3269/tcp:OPNServer Global Catalog SSL"
            "49152:65535/tcp:OPNServer AD RPC Dynamic"
            "67/udp:OPNServer Kea DHCPv4"
        )
        local net_cidr entry spec proto port comment
        for net_cidr in "${allowed_nets[@]}"; do
            for entry in "${ad_ports[@]}"; do
                spec="${entry%%:*}"
                comment="${entry#*:}"
                port="${spec%/*}"
                proto="${spec#*/}"
                if [[ -n "${primary_iface}" && -n "${lan_cidr}" ]]; then
                    ufw allow in on "${primary_iface}" from "${net_cidr}" to any port "${port}" proto "${proto}" comment "${comment}" >/dev/null
                else
                    ufw allow from "${net_cidr}" to any port "${port}" proto "${proto}" comment "${comment}" >/dev/null
                fi
            done
        done
    else
        log "UFW inativo ou ausente; perfil /etc/ufw/applications.d/opnserver preparado."
    fi

    log "Nginx HTTPS ativo em https://${ip}:${HTTPS_PORT}"
}

# ===========================================================================
# STEP 6: Ativação Atômica, Serviços systemd, CLI e Healthcheck com Polling
# ===========================================================================
rollback_current_link() {
    if [[ -n "${PREV_RELEASE}" && -d "${PREV_RELEASE}" ]]; then
        warn "Revertendo symlink ${CURRENT_LINK} para a release anterior (${PREV_RELEASE})..."
        ln -sfn "${PREV_RELEASE}" "${CURRENT_LINK}"
        systemctl daemon-reload || true
        systemctl restart "${AUTHD_SERVICE}" || true
        systemctl restart "${SERVICE_NAME}" || true
    fi
}

step_6_activate_and_verify() {
    if [[ -L "${CURRENT_LINK}" ]]; then
        local prev
        prev="$(readlink -f "${CURRENT_LINK}" || true)"
        save_state PREV_RELEASE "${prev}"
        PREV_RELEASE="${prev}"
    fi

    log "Ativando release ${RELEASE_VERSION} atomicamente em ${CURRENT_LINK}..."
    ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}"

    # Instala CLI /usr/local/bin/opnserver
    if [[ -f "${CURRENT_LINK}/scripts/opnserver-cli.sh" ]]; then
        install -o root -g root -m 0755 "${CURRENT_LINK}/scripts/opnserver-cli.sh" "${CLI_BIN}"
        log "Comando administrativo instalado em ${CLI_BIN}."
    fi

    # Instala e inicia daemon privilegiado opnserver-authd
    if [[ -f "${CURRENT_LINK}/system/authd/opnserver-authd.py" && -d "${CURRENT_LINK}/system/authd/opnauthd" && -f "${CURRENT_LINK}/system/systemd/opnserver-authd.service" ]]; then
        log "Instalando daemon privilegiado (opnserver-authd)..."
        if [[ -f "${CURRENT_LINK}/system/pam/opnserver" ]]; then
            install -o root -g root -m 0644 "${CURRENT_LINK}/system/pam/opnserver" "/etc/pam.d/opnserver"
        fi
        install -d -o root -g root -m 0755 "/usr/local/libexec"
        install -d -o root -g root -m 0750 "/usr/local/lib/opnserver-authd"
        rm -rf "/usr/local/lib/opnserver-authd/opnauthd.new"
        cp -a "${CURRENT_LINK}/system/authd/opnauthd" "/usr/local/lib/opnserver-authd/opnauthd.new"
        chown -R root:root "/usr/local/lib/opnserver-authd/opnauthd.new"
        find "/usr/local/lib/opnserver-authd/opnauthd.new" -type d -exec chmod 0750 {} +
        find "/usr/local/lib/opnserver-authd/opnauthd.new" -type f -exec chmod 0640 {} +
        rm -rf "/usr/local/lib/opnserver-authd/opnauthd"
        mv "/usr/local/lib/opnserver-authd/opnauthd.new" "/usr/local/lib/opnserver-authd/opnauthd"

        install -o root -g root -m 0750 "${CURRENT_LINK}/system/authd/opnserver-authd.py" "/usr/local/libexec/opnserver-authd.py"
        install -o root -g root -m 0644 "${CURRENT_LINK}/system/systemd/opnserver-authd.service" "/etc/systemd/system/${AUTHD_SERVICE}"

        systemctl daemon-reload
        systemctl enable "${AUTHD_SERVICE}" >/dev/null 2>&1
        systemctl restart "${AUTHD_SERVICE}"

        log "Aguardando socket ${AUTHD_SOCK} (até 15s)..."
        if ! wait_for_socket "${AUTHD_SOCK}" 15 || ! systemctl is-active --quiet "${AUTHD_SERVICE}"; then
            err "Daemon ${AUTHD_SERVICE} não subiu ou socket ${AUTHD_SOCK} ausente."
            journalctl -u "${AUTHD_SERVICE}" -n 25 --no-pager >&2 || true
            rollback_current_link
            return 1
        fi
        log "Daemon ${AUTHD_SERVICE} ativo com socket pronto."
    fi

    # Configura e inicia opnserver-backend.service apontando para /opt/opnserver/current/backend
    log "Configurando serviço systemd (${SERVICE_NAME})..."
    cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=OPNServer FastAPI Backend
After=network.target ${AUTHD_SERVICE}
StartLimitIntervalSec=60
StartLimitBurst=10

[Service]
Type=simple
User=${API_USER}
Group=${DB_GROUP}
WorkingDirectory=${CURRENT_LINK}/backend
EnvironmentFile=${ENV_FILE}
# Mantido explicitamente com --workers 1 pois _ACTIVE_TERMINAL_PIDS, jobs do Explorer
# e o worker de logonHours mantêm estado em memória no processo FastAPI.
ExecStart=${CURRENT_LINK}/backend/.venv/bin/uvicorn app.main:app --host \${OPNSERVER_HOST} --port \${OPNSERVER_PORT} --workers 1
Restart=always
RestartSec=3
LimitNOFILE=65536
MemoryHigh=384M
MemoryMax=512M

NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=no
ReadWritePaths=${DB_DIR} -/home/${LOCAL_ADMIN_USER} -/srv/shares -/var/lib/samba/sysvol

[Install]
WantedBy=multi-user.target
EOF

    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}" >/dev/null 2>&1
    systemctl restart "${SERVICE_NAME}"

    log "Validando saúde da API FastAPI (polling até 20s)..."
    local health_local="" health_proxy=""
    if ! health_local="$(wait_for_healthcheck "http://${LISTEN_HOST}:${LISTEN_PORT}/api/health" 20 0)"; then
        err "API FastAPI não ficou saudável em http://${LISTEN_HOST}:${LISTEN_PORT}/api/health."
        journalctl -u "${SERVICE_NAME}" -n 30 --no-pager >&2 || true
        rollback_current_link
        return 1
    fi
    log "API FastAPI saudável (${LISTEN_HOST}:${LISTEN_PORT}): ${health_local}"

    if ! health_proxy="$(wait_for_healthcheck "https://127.0.0.1:${HTTPS_PORT}/api/health" 15 1)"; then
        err "Proxy HTTPS Nginx não respondeu em https://127.0.0.1:${HTTPS_PORT}/api/health."
        journalctl -u nginx -n 20 --no-pager >&2 || true
        rollback_current_link
        return 1
    fi
    log "Proxy HTTPS Nginx validado (:${HTTPS_PORT}/api/health): ${health_proxy}"
}

# ===========================================================================
# STEP 7: Relatório Auditável e Resumo Final
# ===========================================================================
add_verify_row() {
    local label="$1"
    local status="$2"
    local detail="$3"
    VERIFY_REPORT+="$(printf '  [%-7s] %-38s %s\n' "${status}" "${label}" "${detail}")"$'\n'
}

collect_verification_report() {
    VERIFY_REPORT=""

    if [[ -L "${CURRENT_LINK}" && -f "${CURRENT_LINK}/VERSION" ]]; then
        add_verify_row "Release Ativa" "OK" "$(cat "${CURRENT_LINK}/VERSION") (${CURRENT_LINK})"
    else
        add_verify_row "Release Ativa" "ERRO" "Symlink ${CURRENT_LINK} ausente"
    fi

    if systemctl is-active --quiet nginx && [[ -f "${WEB_ROOT}/index.html" ]]; then
        add_verify_row "Webserver Nginx (:8001 HTTPS)" "OK" "$(nginx -v 2>&1)"
    else
        add_verify_row "Webserver Nginx (:8001 HTTPS)" "ERRO" "Inativo ou index.html ausente"
    fi

    if [[ -f "${SSL_CERT}" && -f "${SSL_KEY}" ]]; then
        add_verify_row "Certificado SSL" "OK" "${SSL_CERT}"
    else
        add_verify_row "Certificado SSL" "ERRO" "Ausente em ${SSL_DIR}"
    fi

    if [[ -f "${DB_FILE}" ]] && command -v sqlite3 >/dev/null 2>&1; then
        local tables_cnt
        tables_cnt="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
        add_verify_row "Banco SQLite" "OK" "${DB_FILE} (${tables_cnt} tabelas)"
    else
        add_verify_row "Banco SQLite" "ERRO" "Banco ausente"
    fi

    if systemctl is-active --quiet "${SERVICE_NAME}" && curl -kfsS --max-time 3 "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        add_verify_row "API FastAPI + Proxy /api/" "OK" "${LISTEN_HOST}:${LISTEN_PORT} -> :${HTTPS_PORT}/api/"
    else
        add_verify_row "API FastAPI + Proxy /api/" "ERRO" "Serviço inativo ou sem resposta no healthcheck"
    fi

    if systemctl is-active --quiet "${AUTHD_SERVICE}" && [[ -S "${AUTHD_SOCK}" ]]; then
        add_verify_row "Daemon PAM (opnserver-authd)" "OK" "Ativo (${AUTHD_SOCK})"
    else
        add_verify_row "Daemon PAM (opnserver-authd)" "ERRO" "Serviço inativo ou socket ausente"
    fi

    if [[ -x "${CLI_BIN}" ]]; then
        add_verify_row "CLI Administrativo" "OK" "${CLI_BIN}"
    else
        add_verify_row "CLI Administrativo" "ATENCAO" "Não instalado em ${CLI_BIN}"
    fi

    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1 \
        && id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "${LOCAL_ADMIN_GROUP}" \
        && ! id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "sudo"; then
        add_verify_row "Usuário Local Ubuntu" "OK" "${LOCAL_ADMIN_USER} (grupo ${LOCAL_ADMIN_GROUP}, sem sudo)"
    else
        add_verify_row "Usuário Local Ubuntu" "ERRO" "Usuário ${LOCAL_ADMIN_USER} inválido ou ausente"
    fi
}

write_final_log() {
    collect_verification_report
    local ip_display="${SERVER_IP:-$(detect_primary_ip)}"

    {
        echo "=========================================================================="
        echo " OPNServer - Relatório de Instalação em Produção"
        echo "=========================================================================="
        echo "Data/Hora      : $(date '+%Y-%m-%d %H:%M:%S %Z')"
        echo "Versão         : ${RELEASE_VERSION:-desconhecida}"
        echo "Canal / Modo   : ${OPT_BRANCH:+branch:${OPT_BRANCH}}${OPT_BRANCH:-${OPT_CHANNEL}}"
        echo "Hostname       : $(hostname 2>/dev/null || echo 'desconhecido')"
        echo "IP do Servidor : ${ip_display}"
        echo "Sistema        : $(grep '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"' || uname -a)"
        echo "Kernel         : $(uname -r)"
        echo "URL do Painel  : https://${ip_display}:${HTTPS_PORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 1. STATUS DAS ETAPAS (STEP 0 a STEP 6)"
        echo "--------------------------------------------------------------------------"
        local s
        for s in 0 1 2 3 4 5 6; do
            local st="${STEP_STATUS[${s}]:-NAO EXEC}"
            local nm="${STEP_NAME[${s}]:-Não executado}"
            local nt="${STEP_NOTES[${s}]:-}"
            printf 'STEP %d [%-8s] - %s' "${s}" "${st}" "${nm}"
            [[ -n "${nt}" ]] && printf ' (%s)' "${nt}"
            printf '\n'
        done
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 2. VERIFICAÇÃO DE COMPONENTES"
        echo "--------------------------------------------------------------------------"
        printf '%s' "${VERIFY_REPORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 3. LOG DETALHADO DA EXECUÇÃO"
        echo "--------------------------------------------------------------------------"
        cat "${DETAIL_LOG}"
    } > "${LOG_FILE}"

    chown root:"${DB_GROUP}" "${LOG_FILE}" 2>/dev/null || true
    chmod 0640 "${LOG_FILE}"

    local desktop_dir="/home/${LOCAL_ADMIN_USER}/Área de Trabalho"
    if [[ -d "${desktop_dir}" ]]; then
        cp -f "${LOG_FILE}" "${desktop_dir}/log-install.txt"
        chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "${desktop_dir}/log-install.txt"
        chmod 0640 "${desktop_dir}/log-install.txt"
    fi
}

# ---------------------------------------------------------------------------
# Ponto de Entrada Principal (encapsulado em main para proteção contra pipe)
# ---------------------------------------------------------------------------
main() {
    parse_args "$@"

    if [[ "${EUID}" -ne 0 ]]; then
        err "Execute este instalador como root (ex.: sudo bash install.sh)."
        exit 1
    fi

    init_runtime

    # Trava exclusiva contra execuções paralelas
    exec 9>"${LOCK_FILE}"
    if ! flock -n 9; then
        err "Outra instalação ou atualização do OPNServer já está em andamento (${LOCK_FILE})."
        exit 1
    fi

    # Execução sequencial com Fail-Fast em etapas críticas
    if run_step 0 "Preflight (SO, recursos, portas, rede e timezone)" step_0_preflight 1; then
        if [[ "${OPT_DRY_RUN}" -eq 1 ]]; then
            echo ""
            echo "=========================================================================="
            echo " DRY-RUN CONCLUÍDO — OPNServer"
            echo " Preflight aprovado sem alterar nenhum arquivo do servidor."
            echo "=========================================================================="
            exit 0
        fi

        run_step 1 "Dependências APT base (sem git em produção)" step_1_install_dependencies 1 \
            && run_step 2 "Identidades, grupos e diretórios" step_2_prepare_identities_and_dirs 1 \
            && run_step 3 "Staging atômico da release e virtualenv offline" step_3_stage_release_and_venv 1 \
            && run_step 4 "Banco de dados SQLite (migrações transacionais)" step_4_prepare_database 1 \
            && run_step 5 "Webserver Nginx HTTPS :8001, TLS, logs e firewall" step_5_configure_webserver_and_network 1 \
            && run_step 6 "Ativação atômica, serviços systemd e healthcheck" step_6_activate_and_verify 1
    fi

    STEP_NAME[7]="Registro do relatório em ${LOG_FILE}"
    if write_final_log; then
        STEP_STATUS[7]="OK"
    else
        STEP_STATUS[7]="ERRO"
        HAS_ERROR=1
    fi

    local final_ip="${SERVER_IP:-$(detect_primary_ip)}"
    echo ""
    echo "=========================================================================="
    echo " RESUMO DA INSTALAÇÃO — OPNServer ${RELEASE_VERSION:+($RELEASE_VERSION)}"
    echo "=========================================================================="
    local s
    for s in 0 1 2 3 4 5 6 7; do
        printf '  STEP %d [%-8s] %s\n' "${s}" "${STEP_STATUS[${s}]:-NAO EXEC}" "${STEP_NAME[${s}]:-Não executado}"
    done
    echo "--------------------------------------------------------------------------"

    if [[ "${HAS_ERROR}" -ne 0 ]]; then
        echo " STATUS FINAL : ERRO"
        echo " A instalação foi interrompida com segurança (fail-fast)."
        echo " Revise o log completo em: ${LOG_FILE}"
        echo "=========================================================================="
        exit 1
    elif [[ "${HAS_WARNING}" -ne 0 ]]; then
        echo " STATUS FINAL : ATENCAO (revise o log para verificar os avisos)"
    else
        echo " STATUS FINAL : SUCESSO"
        echo " OPNServer instalado e validado com sucesso!"
    fi

    echo " Versão       : ${RELEASE_VERSION}"
    echo " Painel Web   : https://${final_ip}:${HTTPS_PORT}"
    echo " API Interna  : http://${LISTEN_HOST}:${LISTEN_PORT} (via Nginx /api/)"
    echo " Usuário      : ${LOCAL_ADMIN_USER}"
    if [[ "${ADMIN_PASSWORD_CHANGED}" -eq 1 && -n "${LOCAL_ADMIN_PASS}" ]]; then
        echo " Senha        : ${LOCAL_ADMIN_PASS}"
    else
        echo " Senha        : (preservada da instalação anterior)"
    fi
    echo " Comando CLI  : sudo opnserver status | update | rollback"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
}

main "$@"
