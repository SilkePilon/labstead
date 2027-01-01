const user = 'labstead@pbs';

export const readOnly = `(
set -e
proxmox-backup-manager user create ${user} --comment Labstead 2>/dev/null || true
proxmox-backup-manager user delete-token ${user} read >/dev/null 2>&1 || true
secret=$(proxmox-backup-manager user generate-token ${user} read | sed -n 's/.*"value": *"\\([^"]*\\)".*/\\1/p')
for who in ${user} '${user}!read'; do proxmox-backup-manager acl update / Audit --auth-id "$who"; done
printf '\\nAPI token:\\n${user}!read:%s\\n' "$secret"
)`;
