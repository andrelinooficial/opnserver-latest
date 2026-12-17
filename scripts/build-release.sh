#!/usr/bin/env bash
#
# OPNServer - Construtor de Release Imutável (Independente de Plataforma CI)
#
# Gera em dist/:
#   - opnserver-<version>.tar.gz  (apenas artefatos de produção + wheelhouse offline)
#   - SHA256SUMS                  (checksum criptográfico do pacote)
#   - manifest.json               (modelo pronto para stable.json / beta.json)
#
# Uso (em Ubuntu 26.04 local ou no CI):
#   bash scripts/build-release.sh v1.0.0
#   bash scripts/build-release.sh v1.0.0-beta.1
#
set -euo pipefail

VERSION="${1:-}"
if [[ -z "${VERSION}" ]]; then
    printf 'Uso: bash scripts/build-release.sh <versao>  (ex.: v1.0.0 ou v1.0.0-beta.1)\n' >&2
    exit 2
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="${REPO_ROOT}/dist"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

GITHUB_REPO="${OPNSERVER_GITHUB_REPO:-andrelinooficial/opnserver-latest}"
DOWNLOAD_BASE_URL="${OPNSERVER_DOWNLOAD_BASE_URL:-https://github.com/${GITHUB_REPO}/releases/download/${VERSION}}"

log() {
    printf '[build-release] %s\n' "$*"
}

# 1. Pré-validações obrigatórias
log "Validando estrutura do repositório para ${VERSION}..."
[[ -f "${REPO_ROOT}/app/index.html" ]] || { echo "ERRO: app/index.html ausente (execute build do frontend primeiro)." >&2; exit 1; }
[[ -d "${REPO_ROOT}/backend/app" ]] || { echo "ERRO: backend/app ausente." >&2; exit 1; }
[[ -f "${REPO_ROOT}/backend/requirements.txt" ]] || { echo "ERRO: backend/requirements.txt ausente." >&2; exit 1; }
[[ -f "${REPO_ROOT}/database/migrations/001_initial_schema.sql" ]] || { echo "ERRO: migração SQLite inicial ausente." >&2; exit 1; }

log "Verificando finais de linha LF e sintaxe Bash nos scripts..."
while IFS= read -r sh_file; do
    if LC_ALL=C grep -q $'\r' "${sh_file}"; then
        printf 'ERRO: Quebra de linha CRLF detectada em %s (converta para LF).\n' "${sh_file}" >&2
        exit 1
    fi
    bash -n "${sh_file}"
done < <(find "${REPO_ROOT}/scripts" -type f -name '*.sh' | sort)

if command -v shellcheck >/dev/null 2>&1; then
    log "Executando shellcheck..."
    find "${REPO_ROOT}/scripts" -type f -name '*.sh' -print0 | xargs -0 shellcheck -S error
fi

log "Validando compilação do backend e registro de handlers do opnserver-authd..."
python3 -m compileall -q "${REPO_ROOT}/backend/app"
if [[ -d "${REPO_ROOT}/system/authd/opnauthd" ]]; then
    python3 -m compileall -q "${REPO_ROOT}/system/authd/opnauthd" "${REPO_ROOT}/system/authd/opnserver-authd.py"
    PYTHONPATH="${REPO_ROOT}/system/authd" python3 -c "from opnauthd.handlers import register_all_handlers; register_all_handlers()"
fi

# 2. Montagem do staging somente com arquivos de produção
log "Copiando artefatos de produção para staging..."
cp -a "${REPO_ROOT}/app" "${STAGE_DIR}/app"
cp -a "${REPO_ROOT}/backend" "${STAGE_DIR}/backend"
cp -a "${REPO_ROOT}/database" "${STAGE_DIR}/database"
cp -a "${REPO_ROOT}/scripts" "${STAGE_DIR}/scripts"
cp -a "${REPO_ROOT}/system" "${STAGE_DIR}/system"

# Limpa arquivos de desenvolvimento/cache que não devem ir para produção
rm -rf "${STAGE_DIR}/backend/.venv" \
       "${STAGE_DIR}/scripts/build-release.sh" \
       "${STAGE_DIR}/scripts/wrappers" \
       "${STAGE_DIR}/system/authd/tests" \
       "${STAGE_DIR}/system/permissions"
find "${STAGE_DIR}" -type d -name '__pycache__' -exec rm -rf {} +
find "${STAGE_DIR}" -type f -name '*.pyc' -delete

printf '%s\n' "${VERSION}" > "${STAGE_DIR}/VERSION"

# 3. Geração do wheelhouse offline para o Python do Ubuntu 26.04
log "Empacotando dependências Python (wheelhouse) para $(python3 --version) ($(uname -m))..."
mkdir -p "${STAGE_DIR}/wheels"
if ! python3 -m pip download --only-binary=:all: -r "${STAGE_DIR}/backend/requirements.txt" -d "${STAGE_DIR}/wheels" --quiet; then
    log "Algum pacote não possui wheel binário pré-compilado; gerando wheels locais com pip wheel..."
    python3 -m pip wheel -r "${STAGE_DIR}/backend/requirements.txt" -w "${STAGE_DIR}/wheels" --quiet
fi

# 4. Empacotamento .tar.gz + SHA256SUMS + manifest.json
mkdir -p "${DIST_DIR}"
TARBALL_NAME="opnserver-${VERSION}.tar.gz"
TARBALL_PATH="${DIST_DIR}/${TARBALL_NAME}"

log "Gerando ${TARBALL_PATH}..."
tar -czf "${TARBALL_PATH}" -C "${STAGE_DIR}" .

SHA256_VAL="$(sha256sum "${TARBALL_PATH}" | awk '{print $1}')"
printf '%s  %s\n' "${SHA256_VAL}" "${TARBALL_NAME}" > "${DIST_DIR}/SHA256SUMS"

cat > "${DIST_DIR}/manifest.json" <<EOF
{
  "version": "${VERSION}",
  "url": "${DOWNLOAD_BASE_URL}/${TARBALL_NAME}",
  "sha256": "${SHA256_VAL}",
  "built_at": "$(date -u '+%Y-%m-%dT%H:%M:%SZ')",
  "arch": "$(uname -m)",
  "python": "$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
}
EOF

log "Release ${VERSION} gerada com sucesso em ${DIST_DIR}/:"
ls -lh "${TARBALL_PATH}" "${DIST_DIR}/SHA256SUMS" "${DIST_DIR}/manifest.json"
