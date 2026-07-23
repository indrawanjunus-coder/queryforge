#!/usr/bin/env bash
# ============================================================
# QueryForge — PostgreSQL Backup & GitHub Push
# Usage: bash scripts/backup.sh
# Requires: GITHUB_TOKEN env var set, git origin configured
# ============================================================
set -e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="$REPO_ROOT/backups"
TIMESTAMP="$(date +%Y-%m-%d_%H-%M-%S)"
FILENAME="db-$TIMESTAMP.sql"
FILEPATH="$BACKUP_DIR/$FILENAME"

echo "▶ Memulai backup PostgreSQL → $FILENAME"

# ── 1. pg_dump ───────────────────────────────────────────────
pg_dump "$DATABASE_URL" \
  --no-password \
  --format=plain \
  --encoding=UTF8 \
  --file="$FILEPATH"

echo "✅ Dump selesai: $(du -sh "$FILEPATH" | cut -f1)"

# ── 2. Keep only last 30 backups ─────────────────────────────
cd "$BACKUP_DIR"
ls -t db-*.sql 2>/dev/null | tail -n +31 | xargs -r rm --
echo "🗑  File lama dibersihkan (max 30 file disimpan)"

# ── 3. Git commit & push ─────────────────────────────────────
cd "$REPO_ROOT"

git config user.email "backup@queryforge.local" 2>/dev/null || true
git config user.name  "QueryForge Backup" 2>/dev/null || true

git add backups/

if git diff --cached --quiet; then
  echo "ℹ️  Tidak ada perubahan untuk di-commit"
  exit 0
fi

git commit -m "backup: $FILENAME"

if [ -z "$GITHUB_TOKEN" ]; then
  echo "⚠️  GITHUB_TOKEN tidak diset — push dilewati. Set env var lalu jalankan ulang."
  exit 1
fi

REMOTE_URL="https://indrawanjunus-coder:${GITHUB_TOKEN}@github.com/indrawanjunus-coder/queryforge.git"
git push "$REMOTE_URL" HEAD:main

echo "🚀 Backup berhasil di-push ke GitHub!"
