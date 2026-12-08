#!/usr/bin/env bash
set -euo pipefail

# diff-aistudio-zip.sh
# Compares a newly exported Google AI Studio Android .zip against /home/antigravity/starvault
# and maps changed Kotlin/resource files to their /home/antigravity/starvault-web/src/ counterparts.

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-new-aistudio-starvault.zip> [baseline-android-dir]" >&2
  exit 1
fi

ZIP_PATH="$1"
BASELINE_DIR="${2:-/home/antigravity/starvault}"
WEB_DIR="/home/antigravity/starvault-web"

if [ ! -f "${ZIP_PATH}" ]; then
  echo "Error: ZIP file not found: ${ZIP_PATH}" >&2
  exit 1
fi

if [ ! -d "${BASELINE_DIR}" ]; then
  echo "Error: Baseline Android directory not found: ${BASELINE_DIR}" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d -t starvault-aistudio-diff-XXXXXX)"
trap 'rm -rf "${TMP_DIR}"' EXIT

unzip -q -o "${ZIP_PATH}" -d "${TMP_DIR}"

# Handle archives that either extract directly or wrap in a single top-level folder
NEW_DIR="${TMP_DIR}"
if [ ! -f "${NEW_DIR}/build.gradle.kts" ] && [ ! -d "${NEW_DIR}/app" ]; then
  FIRST_SUBDIR="$(find "${TMP_DIR}" -mindepth 1 -maxdepth 1 -type d | head -n 1 || true)"
  if [ -n "${FIRST_SUBDIR}" ] && { [ -f "${FIRST_SUBDIR}/build.gradle.kts" ] || [ -d "${FIRST_SUBDIR}/app" ]; }; then
    NEW_DIR="${FIRST_SUBDIR}"
  fi
fi

map_to_web_counterpart() {
  local rel="$1"
  case "${rel}" in
    app/src/main/java/com/example/data/model/Models.kt)
      echo "src/data/model/models.ts" ;;
    app/src/main/java/com/example/data/local/AtomicJsonStorage.kt)
      echo "src/data/local/browserJsonStorage.ts" ;;
    app/src/main/java/com/example/data/local/SampleStarsProvider.kt)
      echo "src/data/local/sampleStarsProvider.ts" ;;
    app/src/main/java/com/example/data/remote/GitHubSyncClient.kt)
      echo "src/data/remote/githubSyncClient.ts" ;;
    app/src/main/java/com/example/data/remote/ai/AiJsonParser.kt)
      echo "src/data/remote/ai/aiJsonParser.ts" ;;
    app/src/main/java/com/example/data/remote/ai/AiProvider.kt)
      echo "src/data/remote/ai/aiProvider.ts" ;;
    app/src/main/java/com/example/data/remote/ai/StarVaultAiService.kt)
      echo "src/data/remote/ai/starVaultAiService.ts" ;;
    app/src/main/java/com/example/data/repository/StarVaultRepository.kt)
      echo "src/data/repository/starVaultRepository.ts" ;;
    app/src/main/java/com/example/data/sync/StarSyncScheduler.kt|app/src/main/java/com/example/data/sync/StarSyncWorker.kt)
      echo "src/state/useStarVaultViewModel.ts (web visibility/interval auto-sync)" ;;
    app/src/main/java/com/example/ui/StarVaultViewModel.kt)
      echo "src/state/useStarVaultViewModel.ts" ;;
    app/src/main/java/com/example/ui/StarVaultApp.kt)
      echo "src/ui/StarVaultApp.tsx" ;;
    app/src/main/java/com/example/ui/screens/StarsScreen.kt)
      echo "src/ui/screens/StarsScreen.tsx" ;;
    app/src/main/java/com/example/ui/screens/CollectionsScreen.kt)
      echo "src/ui/screens/CollectionsScreen.tsx" ;;
    app/src/main/java/com/example/ui/screens/SettingsScreen.kt)
      echo "src/ui/screens/SettingsScreen.tsx" ;;
    app/src/main/java/com/example/ui/components/BulkAssignComponents.kt)
      echo "src/ui/components/BulkAssignComponents.tsx" ;;
    app/src/main/java/com/example/ui/components/LanguageBadge.kt)
      echo "src/ui/components/LanguageBadge.tsx" ;;
    app/src/main/java/com/example/ui/components/RepoCard.kt)
      echo "src/ui/components/RepoCard.tsx" ;;
    app/src/main/java/com/example/ui/components/RepoDetailSheet.kt)
      echo "src/ui/components/RepoDetailSheet.tsx" ;;
    app/src/main/java/com/example/ui/theme/Color.kt|app/src/main/java/com/example/ui/theme/Theme.kt|app/src/main/java/com/example/ui/theme/Type.kt)
      echo "src/ui/theme/tokens.css & src/ui/theme/global.css" ;;
    app/src/test/java/com/example/StarVaultDataTest.kt)
      echo "src/test/starVaultData.test.ts" ;;
    app/src/main/res/font/*)
      echo "public/fonts/$(basename "${rel}")" ;;
    app/src/main/res/drawable/*|app/src/main/res/mipmap-xxhdpi/*)
      echo "public/images/$(basename "${rel}")" ;;
    *)
      echo "(no direct web counterpart)" ;;
  esac
}

echo "=== StarVault AI Studio Diff ==="
echo "Baseline : ${BASELINE_DIR}"
echo "New ZIP  : ${ZIP_PATH}"
echo "Web App  : ${WEB_DIR}"
echo ""

DIFF_OUTPUT="$(diff -rq \
  --exclude='.gradle' \
  --exclude='build' \
  --exclude='debug.keystore' \
  --exclude='local.properties' \
  --exclude='.kotlin' \
  --exclude='.git' \
  --exclude='.idea' \
  "${BASELINE_DIR}" "${NEW_DIR}" || true)"

if [ -z "${DIFF_OUTPUT}" ]; then
  echo "No differences found between baseline and ZIP."
  exit 0
fi

echo "--- Raw Changes ---"
echo "${DIFF_OUTPUT}"
echo ""
echo "--- Mapped Web Counterparts ---"

while IFS= read -r line; do
  [ -z "${line}" ] && continue
  status=""
  rel=""

  if [[ "${line}" == Files\ * ]]; then
    # Format: Files <base>/<rel> and <new>/<rel> differ
    path_part="${line#Files }"
    path_part="${path_part%% and *}"
    rel="${path_part#"${BASELINE_DIR}/"}"
    status="MODIFIED"
  elif [[ "${line}" == Only\ in\ * ]]; then
    # Format: Only in <dir>: <file>
    dir_part="${line#Only in }"
    file_part="${dir_part##*: }"
    dir_part="${dir_part%: *}"
    if [[ "${dir_part}" == "${NEW_DIR}"* ]]; then
      rel_dir="${dir_part#"${NEW_DIR}"}"
      rel_dir="${rel_dir#/}"
      rel="${rel_dir:+${rel_dir}/}${file_part}"
      status="ADDED"
    else
      rel_dir="${dir_part#"${BASELINE_DIR}"}"
      rel_dir="${rel_dir#/}"
      rel="${rel_dir:+${rel_dir}/}${file_part}"
      status="REMOVED"
    fi
  fi

  if [ -n "${rel}" ]; then
    web_target="$(map_to_web_counterpart "${rel}")"
    printf "[%-8s] %-68s -> %s\n" "${status}" "${rel}" "${web_target}"
  fi
done <<< "${DIFF_OUTPUT}"
