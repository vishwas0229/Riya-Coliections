#!/bin/bash

# Riya Collections Integrated Application - Deployment Script
# This script automates the deployment process for the integrated frontend-backend structure
# 
# Requirements: 14.1, 14.3, Frontend-Backend Integration

set -euo pipefail
umask 077

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DEPLOYMENT_DIR="$SCRIPT_DIR/.."
BACKUP_DIR="$PROJECT_ROOT/storage/backups"
LOG_FILE="$PROJECT_ROOT/logs/deployment.log"
WEB_ROOT="$PROJECT_ROOT/public"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Logging function
log() {
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')]${NC} $1"
    echo "[$(date +'%Y-%m-%d %H:%M:%S')] $1" >> "$LOG_FILE"
}

error() {
    echo -e "${RED}[ERROR]${NC} $1" >&2
    if [[ -d "$(dirname "$LOG_FILE")" ]]; then echo "[ERROR] $1" >> "$LOG_FILE"; fi
}

success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
    echo "[SUCCESS] $1" >> "$LOG_FILE"
}

warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
    echo "[WARNING] $1" >> "$LOG_FILE"
}

# Help function
show_help() {
    cat << EOF
Riya Collections PHP Backend Deployment Script

Usage: $0 [OPTIONS] ENVIRONMENT

ENVIRONMENTS:
    production      Deploy to production environment
    staging         Deploy to staging environment
    infinityfree    Deploy to InfinityFree hosting

OPTIONS:
    -h, --help      Show this help message
    -b, --backup    Create backup before deployment
    -s, --skip-db   Skip database migration
    -t, --test      Check PHP, shell and JS syntax and links
    -v, --verbose   Verbose output
    --dry-run       Show what would be done without executing

EXAMPLES:
    $0 production --backup --test
    $0 staging --skip-db
    $0 infinityfree --backup
    $0 --dry-run production

EOF
}

# Parse command line arguments
ENVIRONMENT=""
CREATE_BACKUP=false
SKIP_DB=false
RUN_TESTS=false
VERBOSE=false
DRY_RUN=false

while [[ $# -gt 0 ]]; do
    case $1 in
        -h|--help)
            show_help
            exit 0
            ;;
        -b|--backup)
            CREATE_BACKUP=true
            shift
            ;;
        -s|--skip-db)
            SKIP_DB=true
            shift
            ;;
        -t|--test)
            RUN_TESTS=true
            shift
            ;;
        -v|--verbose)
            VERBOSE=true
            shift
            ;;
        --dry-run)
            DRY_RUN=true
            shift
            ;;
        production|staging|infinityfree)
            ENVIRONMENT="$1"
            shift
            ;;
        *)
            error "Unknown option: $1"
            show_help
            exit 1
            ;;
    esac
done

# Validate environment
if [[ -z "$ENVIRONMENT" ]]; then
    error "Environment is required"
    show_help
    exit 1
fi

# Validate environment value
case "$ENVIRONMENT" in
    production|staging|infinityfree)
        ;;
    *)
        error "Invalid environment: $ENVIRONMENT"
        error "Valid environments: production, staging, infinityfree"
        exit 1
        ;;
esac

cd "$PROJECT_ROOT"
for file in public/index.php public/config.php public/.htaccess app/config/database/migrate.php; do
    if [[ ! -f "$file" ]]; then error "Missing $file"; exit 1; fi
done
if [[ "$DRY_RUN" == true ]]; then
    echo "Would validate $ENVIRONMENT settings and prepare the local release in $PROJECT_ROOT"
    echo "Backup $CREATE_BACKUP, tests $RUN_TESTS, skip migrations $SKIP_DB"
    echo "Serve $WEB_ROOT with PHP and MySQL. No files or databases changed."
    exit 0
fi

mkdir -p "$PROJECT_ROOT/logs" "$BACKUP_DIR"
log "Preparing $ENVIRONMENT in $PROJECT_ROOT"
target="$ENVIRONMENT"
if [[ "$target" == infinityfree ]]; then target=production; fi
php -r 'require "app/config/environment.php";
    if (env("APP_ENV") !== $argv[1] || env("APP_DEBUG",false)) {
        throw new RuntimeException("Set the requested APP_ENV and disable APP_DEBUG before deployment.");
    }' "$target"
if [[ "$RUN_TESTS" == true ]]; then
    find public app deployment database tests -name '*.php' -print0 | xargs -0 -n1 php -l >/dev/null
    find public -name '*.js' -print0 | xargs -0 -n1 node --check
    bash -n deployment/scripts/deploy.sh
    node tests/links.mjs
fi
if [[ "$CREATE_BACKUP" == true ]]; then
    dest="$(mktemp -d "$BACKUP_DIR/pre-deploy-$ENVIRONMENT-XXXXXXXX")"
    # mysqldump must finish successfully before the dump is named or migrations start.
    php -r 'require "app/config/environment.php";
        putenv("MYSQL_PWD=" . env("DB_PASSWORD", ""));
        $proc=proc_open(["mysqldump","--single-transaction","--no-tablespaces",
            "--host=".env("DB_HOST"),"--port=".env("DB_PORT",3306),
            "--user=".env("DB_USER"),"--",env("DB_NAME")], [], $pipes);
        exit(is_resource($proc) ? proc_close($proc) : 1);' > "$dest/database.partial"
    test -s "$dest/database.partial"
    mv "$dest/database.partial" "$dest/database.sql"
    cp -R app/config public/.htaccess "$dest/"
    if [[ -f .env ]]; then cp .env "$dest/"; fi
    if [[ -d public/uploads ]]; then cp -R public/uploads "$dest/"; fi
    success "Backup written to $dest"
fi
mkdir -p storage/cache app/logs storage/logs
mkdir -p -m 755 public/uploads public/uploads/products
if [[ -f .env ]]; then chmod 600 .env; fi
if [[ "$SKIP_DB" == false ]]; then
    php app/config/database/migrate.php migrate
fi
rm -f storage/cache/store-routes-v2.php
if php -r 'exit(function_exists("imagewebp") ? 0 : 1);'; then
    (umask 022; php -d memory_limit=512M database/build-thumbnails.php)
else
    warning "GD WebP unavailable. Original product images will be used."
fi
success "Local release prepared. Configure the web root as $WEB_ROOT and check /api/health."
