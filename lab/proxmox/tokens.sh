set -e
pveum user add labstead@pve --comment 'Lab access'
pveum acl modify / --users labstead@pve --roles Administrator
reader=$(pveum user token add labstead@pve reader --privsep 1 --output-format json)
pveum acl modify / --tokens 'labstead@pve!reader' --roles PVEAuditor
admin=$(pveum user token add labstead@pve admin --privsep 0 --output-format json)
printf '{"reader":%s,"admin":%s}\n' "$reader" "$admin"
